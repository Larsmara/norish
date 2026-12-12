#!/usr/bin/env bash
# Offline test of release.sh refusals and the happy path, with stubbed docker and local-release.sh.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
t="$(mktemp -d)"; trap 'rm -rf "$t"' EXIT
git init -q --bare "$t/origin.git"
git clone -q "$t/origin.git" "$t/repo" 2>/dev/null
cd "$t/repo"; git config user.email t@t; git config user.name t; git checkout -qb main
mkdir -p tooling/github
cp "$here/release.sh" tooling/github/release.sh
printf '#!/usr/bin/env bash\necho "LOCAL_RELEASE_STUB $*"\n' > tooling/github/local-release.sh
git add -A; git commit -qm one; sha="$(git rev-parse HEAD)"; git push -q origin main
mkdir -p "$t/bin"
printf '#!/usr/bin/env bash\nexec "$@"\n' > "$t/bin/sudo"
printf '#!/usr/bin/env bash\necho "manifest unknown: ${DOCKER_MSG:-}" >&2; exit 1\n' > "$t/bin/docker"
chmod +x "$t/bin/"*; export PATH="$t/bin:$PATH"
tag=v0.28.0-beta-dinner.9
fail() { echo "FAIL: $*" >&2; exit 1; }
refuse() { if "$@" </dev/null >/dev/null 2>&1; then fail "expected refusal: $*"; fi; }

refuse bash tooling/github/release.sh badtag "$sha"
refuse bash tooling/github/release.sh "$tag" abc123
refuse bash tooling/github/release.sh "$tag" "$sha" reuse-dinner3
echo dirty > untracked; refuse bash tooling/github/release.sh "$tag" "$sha"; rm untracked
git checkout -qb side; echo x > x; git add x; git commit -qm side; side="$(git rev-parse HEAD)"; git checkout -q main
refuse bash tooling/github/release.sh "$tag" "$side"                     # not on origin/main
DOCKER_MSG=denied; printf '#!/usr/bin/env bash\necho "unauthorized: denied" >&2; exit 1\n' > "$t/bin/docker"
refuse bash tooling/github/release.sh "$tag" "$sha"                      # auth error is not absence
printf '#!/usr/bin/env bash\necho "manifest unknown" >&2; exit 1\n' > "$t/bin/docker"
echo wrong | refuse bash tooling/github/release.sh "$tag" "$sha"          # wrong confirmation
git rev-parse -q --verify "refs/tags/$tag" >/dev/null && fail "tag created without confirmation"
out="$(echo "$tag" | bash tooling/github/release.sh "$tag" "$sha")"
grep -q "LOCAL_RELEASE_STUB $tag full" <<<"$out" || fail "local-release not run"
git ls-remote --exit-code origin "refs/tags/$tag" >/dev/null || fail "tag not pushed"
refuse bash tooling/github/release.sh "$tag" "$sha"                      # tag now exists
echo "release.sh tests passed"
