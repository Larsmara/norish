#!/usr/bin/env bash
set -euo pipefail
[[ $# -ge 1 && $# -le 2 ]] || exit 2
tag="$1"
mode=full
if [[ $# == 2 ]]; then mode="$2"; fi
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+([.-][A-Za-z0-9]+)*-dinner\.[0-9]+$ ]] || exit 2
[[ "$mode" == full || "$mode" == reuse-dinner3 ]] || exit 2
cd "$(git rev-parse --show-toplevel)"
test -z "$(git status --porcelain)"
sha="$(git rev-parse "refs/tags/$tag^{commit}")"
tree="$(git rev-parse "$sha^{tree}")"
test "$(git rev-parse HEAD^{tree})" = "$tree"
test "$(git ls-remote origin "refs/tags/$tag" "refs/tags/$tag^{}" | tail -1 | cut -f1)" = "$sha"
image="ghcr.io/larsmara/norish:$tag"
if [[ "$mode" == reuse-dinner3 ]]; then
  test "$tag" = v0.28.0-beta-dinner.3
  test "$sha" = 854c3ab3670cd99deaf7621e3c65fe6758b73059
  test "$tree" = a5d414188c4ed50ff6c8855945ae86c39d7d7198
  echo "Reusing owner-verified local checks for exact dinner.3 tree."
fi

export CI=true NODE_ENV=production TURBO_CONCURRENCY=8
export DATABASE_URL=postgresql://ci-user:ci-password@127.0.0.1:1/ci-db
export MASTER_KEY=QmFzZTY0RW5jb2RlZE1hc3RlcktleU1pbjMyQ2hhcnM=
export AUTH_URL=http://localhost:3000 OBSCURA_ENDPOINT=ws://127.0.0.1:9222
export SKIP_ENV_VALIDATION=1 NEXT_PUBLIC_BASE_PATH=
d() { sudo docker "$@"; }
prefix="norish-release-$$"
tmp="$(mktemp -d)"
net="$prefix-net"
pg="$prefix-pg"
kv="$prefix-kv"
app="$prefix-app"
testkv="$prefix-testkv"
candidate="$prefix:test"
cleanup() {
  d rm -fv "$app" "$pg" "$kv" "$testkv" >/dev/null 2>&1 || true
  d network rm "$net" >/dev/null 2>&1 || true
  rm -rf -- "$tmp"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Build from tracked source only, excluding ignored local secrets/data.
mkdir "$tmp/source"
git archive "$sha" | tar -x -C "$tmp/source"
if [[ "$mode" == full ]]; then
  d run -d --name "$testkv" -p 127.0.0.1::6379 valkey/valkey:9 >/dev/null
  port="$(d port "$testkv" 6379/tcp | head -1 | cut -d: -f2)"
  export VALKEY_URL="valkey://127.0.0.1:$port"
  for i in $(seq 1 30); do
    if d exec "$testkv" valkey-cli ping 2>/dev/null | grep -qx PONG; then break; fi
    sleep 1
  done
  d exec "$testkv" valkey-cli ping | grep -qx PONG
  SKIP_PARSER_API_INSTALL=1 pnpm install --frozen-lockfile
  pnpm run deps:cycles
  pnpm run format:check
  pnpm run lint
  pnpm run typecheck
  (cd apps/parser-api && uvx --from uv==0.13.9 uv sync --locked --python 3.15)
  NODE_ENV=test pnpm run test:run
else
  export VALKEY_URL=valkey://127.0.0.1:1
fi
pnpm run build
pnpm --filter @norish/landing exec wrangler --version
if [[ "$mode" == full ]]; then
  pnpm --filter @norish/web exec playwright install chromium
  pnpm --filter @norish/web run test:e2e
  AUTH_URL=http://localhost:3000/norish NEXT_PUBLIC_BASE_PATH=/norish \
    pnpm run build --filter=@norish/web...
  AUTH_URL=http://localhost:3000/norish NEXT_PUBLIC_BASE_PATH=/norish \
    pnpm --filter @norish/web run test:e2e --project=base-path
fi
test -z "$(git status --porcelain)"

d buildx build --platform linux/amd64 --load \
  --label "org.opencontainers.image.revision=$sha" \
  -f "$tmp/source/docker/Dockerfile" -t "$candidate" "$tmp/source"
id="$(d image inspect --format '{{.Id}}' "$candidate")"
src="$tmp/source/packages/db/src"
(cd "$src/migrations-weekly-menu" && find . -type f | LC_ALL=C sort | xargs sha256sum) > "$tmp/repo.sums"
d run --rm --entrypoint sh "$id" -c \
  'cd /app/packages/db/src/migrations-weekly-menu && find . -type f | sort | xargs sha256sum' > "$tmp/image.sums"
diff -u "$tmp/repo.sums" "$tmp/image.sums"
grep -q 0000_weekly_menu_items "$tmp/image.sums"
d run --rm --entrypoint sh "$id" -c 'test -f /app/packages/db/src/migrations/meta/_journal.json'

# Isolated smoke environment: no host ports, production mounts or credentials.
d network create --internal "$net" >/dev/null
d run -d --name "$pg" --network "$net" --network-alias db \
  -e POSTGRES_PASSWORD=norish -e POSTGRES_DB=norish postgres:17-alpine >/dev/null
d run -d --name "$kv" --network "$net" --network-alias valkey valkey/valkey:9 >/dev/null
for i in $(seq 1 60); do
  if d exec "$pg" pg_isready -U postgres -d norish >/dev/null 2>&1 &&
     d exec "$kv" valkey-cli ping 2>/dev/null | grep -qx PONG; then break; fi
  sleep 2
done
d exec "$pg" pg_isready -U postgres -d norish
d exec "$kv" valkey-cli ping | grep -qx PONG
d run -d --name "$app" --network "$net" \
  -e DATABASE_URL=postgres://postgres:norish@db:5432/norish \
  -e VALKEY_URL=valkey://valkey:6379 \
  -e AUTH_URL=http://localhost:3000 \
  -e MASTER_KEY="$MASTER_KEY" \
  -e OBSCURA_ENDPOINT=ws://127.0.0.1:9222 \
  -e OBSCURA_CDP_TOKEN=smoke-test-obscura-token-0123456789abcdef \
  "$id" >/dev/null
live() {
  for i in $(seq 1 60); do
    if d exec "$app" node -e 'fetch("http://127.0.0.1:3000/api/v1/health/live").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' 2>/dev/null; then return 0; fi
    sleep 5
  done
  d logs --tail 80 "$app" >&2
  return 1
}
q() { d exec "$pg" psql -U postgres -d norish -Atc "$1"; }
up="$(find "$src/migrations" -maxdepth 1 -name '*.sql' | wc -l)"
down="$(find "$src/migrations-weekly-menu" -maxdepth 1 -name '*.sql' | wc -l)"
journals() {
  test "$(q 'select count(*) from drizzle.__drizzle_migrations')" = "$up"
  test "$(q 'select count(*) from drizzle.__downstream_migrations')" = "$down"
  test "$(q "select to_regclass('public.weekly_menu_items')")" = weekly_menu_items
}
live
journals
d restart "$app" >/dev/null
live
journals
echo "IMAGE_SMOKE_PASSED source=$sha image=$id"

# Never replace an existing published tag. Auth/network errors are not absence.
if d manifest inspect "$image" >"$tmp/manifest" 2>"$tmp/registry-error"; then
  echo "Refusing to replace existing image $image" >&2
  exit 1
fi
if ! grep -Eiq 'manifest unknown|no such manifest|manifest.*not found' "$tmp/registry-error"; then
  cat "$tmp/registry-error" >&2
  exit 1
fi
echo "Publish tested image $id as $image? Type the release tag:"
read -r confirmation
test "$confirmation" = "$tag"
d tag "$id" "$image"
d push "$image"
d image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$image"
echo "LOCAL_RELEASE_PUBLISHED source=$sha tag=$tag image=$id"
