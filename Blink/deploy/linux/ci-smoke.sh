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

# Verify renewal and ensure refresh credentials cannot access protected routes.
refresh_token=$(printf '%s' "$result" | node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{const v=JSON.parse(s);if(!v.refreshToken)process.exit(1);process.stdout.write(v.refreshToken)})')
renewed=$(curl -fsS -X POST "$base/auth/refresh" -H 'Content-Type: application/json' -d "{\"refreshToken\":\"$refresh_token\"}")
renewed_token=$(printf '%s' "$renewed" | node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{const v=JSON.parse(s);if(!v.accessToken)process.exit(1);process.stdout.write(v.accessToken)})')
curl -fsS -H "Authorization: Bearer $renewed_token" "$base/profile/me" | node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{if(JSON.parse(s).email!=="ci-smoke@example.invalid")process.exit(1)})'
[[ "$(curl -sS -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $refresh_token" "$base/profile/me")" == 401 ]]
[[ "$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$base/auth/refresh" -H 'Content-Type: application/json' -d "{\"refreshToken\":\"$token\"}")" == 401 ]]
echo "Session renewal, access/refresh credential separation passed."

# Cross-client contract: two authenticated sessions read the same database.
png=$(mktemp --suffix=.png)
printf '%s' 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2cAAAAASUVORK5CYII=' | base64 -d > "$png"
created=$(curl -fsS -H "Authorization: Bearer $token" -F "file=@$png;type=image/png" -F "caption=CI cross-client moment" "$base/moments/upload")
rm -f "$png"
moment_id=$(printf '%s' "$created" | node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{const v=JSON.parse(s);if(!v.id)process.exit(1);process.stdout.write(v.id)})')
assert_moment() {
  local auth="$1" path="$2" expected="$3"
  curl -fsS -H "Authorization: Bearer $auth" "$base/$path" | MOMENT_ID="$moment_id" EXPECTED="$expected" node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{const v=JSON.parse(s);if(!Array.isArray(v)||v.some(x=>x.id===process.env.MOMENT_ID)!==(process.env.EXPECTED==="yes"))process.exit(1)})'
}
assert_moment "$token" "moments/mine" yes
assert_moment "$token" "moments" no
assert_moment "$legacy_token" "moments?skip=0&take=40" yes
curl -fsS -D - -o /dev/null -H "Authorization: Bearer $legacy_token" "$base/moments" | grep -i "^cache-control:.*no-store" >/dev/null
forbidden=$(curl -sS -o /dev/null -w '%{http_code}' -X DELETE -H "Authorization: Bearer $legacy_token" "$base/moments/$moment_id")
[[ "$forbidden" == 403 || "$forbidden" == 404 ]]
curl -fsS -X DELETE -H "Authorization: Bearer $token" "$base/moments/$moment_id" >/dev/null
assert_moment "$token" "moments/mine" no
assert_moment "$legacy_token" "moments?skip=0&take=40" no
echo "Cross-client Moment publish, visibility, authorization, cache-control and delete passed."
