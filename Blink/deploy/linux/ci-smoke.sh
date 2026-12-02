#!/usr/bin/env bash
set -Eeuo pipefail
# Only runs on a disposable CI database. Never run this against a live DB.
[[ "${DATABASE_URL:-}" == "mysql://blink:blink@127.0.0.1:3306/blink_ci" ]] ||
  { echo "Refusing smoke test outside the CI database"; exit 1; }
cd "$(dirname "$0")/../.."
(cd apps/api && exec node dist/main.js) > /tmp/blink-ci-api.log 2>&1 &
PID=$!
trap 'kill "$PID" 2>/dev/null || true' EXIT
base=http://127.0.0.1:3000
for i in $(seq 1 30); do
  if curl -fsS "$base/health/ready" >/dev/null; then break; fi
  sleep 1
done
curl -fsS "$base/health/ready"
legacy=$(curl -fsS -X POST "$base/auth/login" -H 'Content-Type: application/json' \
  -d '{"email":"legacy-ci@example.invalid","password":"legacy-test-password-123"}')
legacy_token=$(printf '%s' "$legacy" | node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{const v=JSON.parse(s);if(!v.accessToken)process.exit(1);process.stdout.write(v.accessToken)})')
curl -fsS -H "Authorization: Bearer $legacy_token" "$base/profile/me" | node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{const v=JSON.parse(s);if(v.email!=="legacy-ci@example.invalid"||Number(v.blinkPoints)!==25)process.exit(1)})'
email="ci-smoke@example.invalid"
password="test-password-123"
curl -fsS -X POST "$base/auth/register" -H 'Content-Type: application/json' \
  -d "{\"name\":\"CI Smoke User\",\"email\":\"$email\",\"phoneNumber\":\"+8801700000000\",\"password\":\"$password\"}" >/dev/null
result=$(curl -fsS -X POST "$base/auth/login" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$email\",\"password\":\"$password\"}")
token=$(printf '%s' "$result" | node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{const v=JSON.parse(s);if(!v.accessToken)process.exit(1);process.stdout.write(v.accessToken)})')
curl -fsS -H "Authorization: Bearer $token" "$base/profile/me" | node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{if(JSON.parse(s).email!=="ci-smoke@example.invalid")process.exit(1)})'
curl -fsS -H "Authorization: Bearer $token" "$base/profile/me/bp-activity" | node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{if(!Array.isArray(JSON.parse(s).items))process.exit(1)})'
code=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$base/auth/password/request" -H 'Content-Type: application/json' -d '{"email":"ci-smoke@example.invalid"}')
[[ "$code" == 503 ]]
echo "Legacy account and BP balance preserved; MariaDB signup, login, profile, BP history, readiness and missing-provider handling passed."
