#!/usr/bin/env bash
# Smoke test for a built Simventory image: does it start, migrate, seed and serve?
#
#   bash .github/smoke-test.sh simventory:ci
#
# Runs Postgres and the app on a private Docker network (CONTAINERIZE.md, Lesson 3)
# and cleans up after itself, whether the test passes or fails.
set -euo pipefail

IMAGE="${1:?usage: smoke-test.sh <image>}"
PORT="${SMOKE_PORT:-3100}"
NET=simventory-smoke
DB=simventory-smoke-db
APP=simventory-smoke-app
DB_URL="postgres://simventory:simventory@$DB:5432/simventory"

cleanup() {
  docker rm -f "$APP" "$DB" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
fail() {
  echo "::error::Smoke test failed: $1"
  echo "----- app logs -----"
  docker logs "$APP" 2>&1 | tail -n 50 || true
  exit 1
}
trap cleanup EXIT
cleanup # leftovers from an interrupted run

echo "==> Starting Postgres"
docker network create "$NET" >/dev/null
docker run -d --name "$DB" --network "$NET" \
  -e POSTGRES_USER=simventory -e POSTGRES_PASSWORD=simventory -e POSTGRES_DB=simventory \
  postgres:16-alpine >/dev/null
# -h 127.0.0.1: during first start the image runs a temporary server on a socket
# only, so asking over TCP waits for the real one.
for _ in $(seq 1 30); do
  docker exec "$DB" pg_isready -h 127.0.0.1 -U simventory -d simventory >/dev/null 2>&1 && break
  sleep 1
done
docker exec "$DB" pg_isready -h 127.0.0.1 -U simventory -d simventory >/dev/null || fail "Postgres didn't start"

echo "==> Running the migrations and the seed inside the image"
docker run --rm --network "$NET" -e DATABASE_URL="$DB_URL" "$IMAGE" node scripts/migrate.mjs
docker run --rm --network "$NET" -e DATABASE_URL="$DB_URL" "$IMAGE" node scripts/seed.mjs | grep -v '@simventory.local'

echo "==> Starting the app"
docker run -d --name "$APP" --network "$NET" -p "$PORT:3000" \
  -e DATABASE_URL="$DB_URL" -e SESSION_PASSWORD="$(openssl rand -hex 32)" -e COOKIE_SECURE=false \
  "$IMAGE" >/dev/null

BODY=""
for _ in $(seq 1 30); do
  BODY=$(curl -fsS "http://localhost:$PORT/api/health" 2>/dev/null) && break
  sleep 2
done
echo "    /api/health: ${BODY:-no answer}"
[[ "$BODY" == *'"database":"up"'* ]] || fail "/api/health never reported the database as up"

STATUS=$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$PORT/login")
echo "    /login: HTTP $STATUS"
[[ "$STATUS" == 200 ]] || fail "/login returned HTTP $STATUS"

REDIRECT=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "http://localhost:$PORT/dashboard")
echo "    /dashboard without a login: $REDIRECT"
[[ "$REDIRECT" == 30?' '*/login ]] || fail "/dashboard should redirect to /login when logged out"

echo "Smoke test passed."
