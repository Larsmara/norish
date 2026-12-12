#!/usr/bin/env bash
# One-command downstream release: preflight, tag, then the existing local-release.sh.
#   bash tooling/github/release.sh <tag> <source-sha> [full]
# Everything that can be refused is refused BEFORE the tag is created, because release tags are
# immutable (ruleset protect-release-tags) and a wrong tag cannot be moved or deleted.
set -euo pipefail

usage() { echo "usage: $0 <v*-dinner.N tag> <40-hex source sha> [full]" >&2; exit 2; }
[[ $# -ge 2 && $# -le 3 ]] || usage
tag="$1"
sha="$2"
mode="${3:-full}"
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+([.-][A-Za-z0-9]+)*-dinner\.[0-9]+$ ]] || usage
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || usage
[[ "$mode" == full ]] || { echo "only 'full' is allowed here; reuse modes are for local-release.sh directly" >&2; exit 2; }

cd "$(git rev-parse --show-toplevel)"
image="ghcr.io/larsmara/norish:$tag"
d() { sudo docker "$@"; }

test -z "$(git status --porcelain)" || { echo "Working tree is not clean. Stopping." >&2; exit 1; }
git fetch origin main --tags

git cat-file -e "$sha^{commit}" || { echo "Source $sha is not a known commit. Stopping." >&2; exit 1; }
git merge-base --is-ancestor "$sha" origin/main || { echo "Source $sha is not on origin/main. Stopping." >&2; exit 1; }

if git show-ref --verify --quiet "refs/tags/$tag"; then
  echo "Release tag already exists locally. Stopping." >&2; exit 1
fi
rc=0
git ls-remote --exit-code origin "refs/tags/$tag" >/dev/null || rc=$?
case "$rc" in
  0) echo "Remote release tag already exists. Stopping." >&2; exit 1 ;;
  2) ;;  # no such ref: expected
  *) echo "Could not query the remote for tags (exit $rc). Stopping." >&2; exit 1 ;;
esac

# Absent image is the only acceptable answer; auth and network errors are not absence.
if output="$(d manifest inspect "$image" 2>&1)"; then
  echo "Release image already exists. Stopping." >&2; exit 1
elif ! printf '%s\n' "$output" | grep -Eiq 'manifest unknown|no such manifest|manifest.*not found'; then
  printf '%s\n' "$output" >&2; exit 1
fi

git checkout --detach "$sha"
test "$(git rev-parse HEAD)" = "$sha"
test -z "$(git status --porcelain)"

echo "Tagging $tag on $sha and pushing it. This cannot be undone. Type the tag to continue:"
read -r confirmation
test "$confirmation" = "$tag" || { echo "Not confirmed. Nothing tagged." >&2; exit 1; }

git tag "$tag" "$sha"
git push origin "refs/tags/$tag"

exec bash tooling/github/local-release.sh "$tag" "$mode"
