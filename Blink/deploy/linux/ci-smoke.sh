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

# Exchange attachments: real authenticated participants, unrelated account,
# text compatibility, matching bytes and private download authorization.
json_value() {
  local key="$1"
  KEY="$key" node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{const v=JSON.parse(s)[process.env.KEY];if(!v)process.exit(1);process.stdout.write(String(v))})'
}
post=$(curl -fsS -H "Authorization: Bearer $token" -F 'title=CI private Exchange' -F 'description=Testing private file and photo attachment access.' -F 'kind=OFFER' "$base/Exchange")
post_id=$(printf '%s' "$post" | json_value id)
thread=$(curl -fsS -X POST -H "Authorization: Bearer $legacy_token" "$base/Exchange/$post_id/chats")
thread_id=$(printf '%s' "$thread" | json_value threadId)
chat="$base/Exchange/$post_id/chats/$thread_id"
curl -fsS -H "Authorization: Bearer $legacy_token" -H 'Content-Type: application/json' -d '{"text":"Plain text still works"}' "$chat/messages" >/dev/null
attachment=$(mktemp)
received=$(mktemp)
printf 'Private CI document\n' > "$attachment"
message=$(curl -fsS -H "Authorization: Bearer $legacy_token" -F "file=@$attachment;filename=proposal.txt" -F 'text=See this document' "$chat/attachments")
message_id=$(printf '%s' "$message" | json_value id)
curl -fsS -H "Authorization: Bearer $token" "$chat/attachments/$message_id" > "$received"
cmp "$attachment" "$received"
[[ "$(curl -sS -o /dev/null -w '%{http_code}' "$chat/attachments/$message_id")" == 401 ]]
curl -fsS -X POST "$base/auth/register" -H 'Content-Type: application/json' -d '{"name":"CI Outside Member","email":"outside-ci@example.invalid","phoneNumber":"+8801700000002","password":"test-password-123"}' >/dev/null
outside=$(curl -fsS -X POST "$base/auth/login" -H 'Content-Type: application/json' -d '{"email":"outside-ci@example.invalid","password":"test-password-123"}' | json_value accessToken)
[[ "$(curl -sS -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $outside" "$chat/attachments/$message_id")" == 403 ]]
[[ "$(curl -sS -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $outside" -F "file=@$attachment;filename=outside.txt" "$chat/attachments")" == 403 ]]
printf '%s' 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2cAAAAASUVORK5CYII=' | base64 -d > "$attachment"
photo=$(curl -fsS -H "Authorization: Bearer $token" -F "file=@$attachment;filename=photo.png" "$chat/attachments")
photo_id=$(printf '%s' "$photo" | json_value id)
[[ "$(printf '%s' "$photo" | json_value attachmentMime)" == image/png ]]
curl -fsS -H "Authorization: Bearer $legacy_token" "$chat/attachments/$photo_id" > "$received"
cmp "$attachment" "$received"
curl -fsS -H "Authorization: Bearer $token" "$chat/messages" | node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{const m=JSON.parse(s);if(!m.some(x=>x.text==="Plain text still works")||!m.some(x=>x.attachmentName==="proposal.txt")||!m.some(x=>x.attachmentMime==="image/png"))process.exit(1)})'
rm -f "$attachment" "$received"
echo "Exchange private file/photo transfer, text compatibility and unauthorized access checks passed."

# Private IRL Plan Chat attachment contract, including revocation.
legacy_id=$(curl -fsS -H "Authorization: Bearer $legacy_token" "$base/profile/me" | json_value id)
friend_request=$(curl -fsS -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d "{\"receiverId\":\"$legacy_id\"}" "$base/friends/requests" | json_value id)
curl -fsS -X POST -H "Authorization: Bearer $legacy_token" "$base/friends/requests/$friend_request/accept" >/dev/null
future=$(node -e 'console.log(new Date(Date.now()+86400000).toISOString())')
plan=$(curl -fsS -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d "{\"title\":\"CI private plan\",\"category\":\"Hangout\",\"startsAt\":\"$future\"}" "$base/irl/plans" | json_value id)
chat="$base/irl/plans/$plan"
curl -fsS -H "Authorization: Bearer $legacy_token" -H 'Content-Type: application/json' -d '{"reply":"Interested"}' "$chat/interest" >/dev/null
[[ "$(curl -sS -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $legacy_token" "$chat/messages")" == 403 ]]
curl -fsS -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d "{\"recipientId\":\"$legacy_id\"}" "$chat/invitations" >/dev/null
curl -fsS -H "Authorization: Bearer $legacy_token" -H 'Content-Type: application/json' -d '{"text":"IRL plain message"}' "$chat/messages" >/dev/null
attachment=$(mktemp); received=$(mktemp)
printf 'Private plan document\n' > "$attachment"
doc=$(curl -fsS -H "Authorization: Bearer $legacy_token" -F "file=@$attachment;filename=agenda.txt" -F 'text=Agenda attached' "$chat/attachments" | json_value id)
curl -fsS -H "Authorization: Bearer $token" "$chat/attachments/$doc" > "$received"
cmp "$attachment" "$received"
[[ "$(curl -sS -o /dev/null -w '%{http_code}' "$chat/attachments/$doc")" == 401 ]]
[[ "$(curl -sS -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $outside" "$chat/attachments/$doc")" == 403 ]]
[[ "$(curl -sS -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $outside" -F "file=@$attachment" "$chat/attachments")" == 403 ]]
printf '%s' 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2cAAAAASUVORK5CYII=' | base64 -d > "$attachment"
photo=$(curl -fsS -H "Authorization: Bearer $token" -F "file=@$attachment;filename=photo.png" "$chat/attachments")
photo_id=$(printf '%s' "$photo" | json_value id)
[[ "$(printf '%s' "$photo" | json_value attachmentMime)" == image/png ]]
curl -fsS -H "Authorization: Bearer $legacy_token" "$chat/attachments/$photo_id" > "$received"
cmp "$attachment" "$received"
curl -fsS -H "Authorization: Bearer $token" "$chat/messages" | node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{const m=JSON.parse(s).messages;if(!m.some(x=>x.text==="IRL plain message")||!m.some(x=>x.attachmentName==="agenda.txt")||!m.some(x=>x.attachmentMime==="image/png"))process.exit(1)})'
curl -fsS -X DELETE -H "Authorization: Bearer $token" "$chat/participants/$legacy_id" >/dev/null
[[ "$(curl -sS -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $legacy_token" "$chat/attachments/$photo_id")" == 403 ]]
[[ "$(curl -sS -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $token" "$chat/attachments/$doc")" == 404 ]]
rm -f "$attachment" "$received"
echo "IRL plan text, photo, file, invite authorization and removed participant access passed."

# Real notification ledger, read tracking and account isolation.
notice=$(curl -fsS -H "Authorization: Bearer $legacy_token" "$base/notifications" | node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{const v=JSON.parse(s);const n=v.items.find(x=>x.target==="irl-chat"&&x.title==="You were invited to a plan");if(!n||!v.unreadCount)process.exit(1);console.log(n.id)})')
curl -fsS -X PATCH -H "Authorization: Bearer $outside" "$base/notifications/$notice/read" >/dev/null
curl -fsS -H "Authorization: Bearer $legacy_token" "$base/notifications" | NOTICE="$notice" node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{if(JSON.parse(s).items.find(x=>x.id===process.env.NOTICE)?.readAt)process.exit(1)})'
curl -fsS -X PATCH -H "Authorization: Bearer $legacy_token" "$base/notifications/$notice/read" >/dev/null
curl -fsS -H "Authorization: Bearer $legacy_token" "$base/notifications" | NOTICE="$notice" node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{if(!JSON.parse(s).items.find(x=>x.id===process.env.NOTICE)?.readAt)process.exit(1)})'
curl -fsS -X PATCH -H "Authorization: Bearer $legacy_token" "$base/notifications/read-all" | node -e 'let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{if(JSON.parse(s).unreadCount!==0)process.exit(1)})'
echo "Notification event, recipient isolation and persistent read tracking passed."
