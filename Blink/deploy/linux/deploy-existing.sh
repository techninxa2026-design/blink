#!/usr/bin/env bash
# Safe, repeatable, data-preserving deployment to the existing Blink Kali server.
set -Eeuo pipefail
umask 027
[[ $EUID -eq 0 ]] || { echo "Run using sudo env PATH=\"\$PATH\" bash ..."; exit 1; }
ROOT=/var/www/blink
REPO=$ROOT/repo
CURRENT=$ROOT/current
ENV_FILE=/etc/blink/api.env
SERVICE=blink-api.service
SITE=https://techninxa.com
API=https://api.techninxa.com
DB=blink_db
die(){ echo "ERROR: $*" >&2; exit 1; }
for command in git node pnpm curl mariadb-dump gzip tar python3 nginx systemctl flock runuser; do
  command -v "$command" >/dev/null || die "Missing required command: $command"
done
exec 9>/run/lock/blink-deployment.lock
flock -n 9 || die "Another Blink deployment is active."
OWNER=$(stat -c '%U' "$REPO")
[[ "$OWNER" != root ]] || OWNER="${SUDO_USER:-root}"
as_owner(){ runuser -u "$OWNER" -- env PATH="$PATH" "$@"; }
[[ -L "$CURRENT" ]] || die "$CURRENT must be an existing release symlink; no changes made."
OLD=$(realpath -e "$CURRENT")
[[ "$OLD" == "$ROOT/releases/"* ]] || die "Unexpected active release: $OLD"
[[ -f "$ENV_FILE" ]] || die "Expected protected environment file $ENV_FILE is missing. Preserve the current service configuration first."
[[ "$(stat -c '%a' "$ENV_FILE")" == 600 ]] || die "$ENV_FILE must be mode 600."
[[ -d "$OLD/Blink/apps/api" || -d "$OLD/apps/api" ]] || die "Unknown release layout."
if [[ -d "$OLD/Blink/apps/api" ]]; then
  SUFFIX=/Blink; OLD_API="$OLD/Blink/apps/api"
else
  SUFFIX=; OLD_API="$OLD/apps/api"
fi
WORK_DIR=$(systemctl show "$SERVICE" -p WorkingDirectory --value)
ENV_FILES=$(systemctl show "$SERVICE" -p EnvironmentFiles --value)
EXEC_START=$(systemctl show "$SERVICE" -p ExecStart --value)
[[ "$WORK_DIR" == "$CURRENT$SUFFIX/apps/api" ]] ||
  die "Existing service WorkingDirectory must use $CURRENT$SUFFIX/apps/api. Inspect systemctl show before changing service."
[[ "$EXEC_START" == *"$CURRENT"* || "$EXEC_START" == *"dist/main.js"* ]] ||
  die "Existing service ExecStart does not match the release layout."
[[ "$ENV_FILES" == *"$ENV_FILE"* ]] ||
  die "Existing service must load $ENV_FILE through systemd EnvironmentFile."
nginx -t
NGINX_CONFIG=$(nginx -T 2>/dev/null)
grep -Fq "$CURRENT$SUFFIX/apps/web/dist" <<<"$NGINX_CONFIG" ||
  die "Nginx must serve the current release web/dist path; no routing changes made."
systemctl is-active --quiet "$SERVICE" || die "Blink API is not active before deployment."
systemctl is-active --quiet mariadb || die "MariaDB is not active."
systemctl is-active --quiet nginx || die "Nginx is not active."
node --env-file="$ENV_FILE" -e '
  let url; try { url = new URL(process.env.DATABASE_URL || ""); } catch { throw Error("DATABASE_URL is absent or invalid"); }
  if (url.protocol !== "mysql:" || !["127.0.0.1","localhost"].includes(url.hostname)
    || url.pathname !== "/blink_db" || (url.port && url.port !== "3306"))
    throw Error("Database target must be the existing local blink_db on port 3306");
  if (!process.env.JWT_SECRET) throw Error("Existing JWT_SECRET is missing");
  if (Number(process.versions.node.split(".")[0]) < 24) throw Error("Use Node.js 24 or newer");
'
# Fetch without updating the old worktree: it may contain old tracked media.
as_owner git -C "$REPO" fetch origin main
SHA=$(as_owner git -C "$REPO" rev-parse origin/main)
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
RELEASE="$ROOT/releases/main-${SHA:0:12}-$STAMP"
BACKUP="/var/backups/blink/$STAMP-${SHA:0:12}"
install -d -m 0755 "$ROOT/releases"
install -d -m 0755 "$RELEASE"
install -d -m 0700 "$BACKUP"
if [[ -n "$SUFFIX" ]]; then
  as_owner git -C "$REPO" archive "$SHA" | tar -xf - -C "$RELEASE"
else
  as_owner git -C "$REPO" archive "$SHA" Blink | tar -xf - --strip-components=1 -C "$RELEASE"
fi
WORKSPACE="$RELEASE$SUFFIX"
NEW_API="$WORKSPACE/apps/api"
[[ -f "$WORKSPACE/pnpm-lock.yaml" ]] || die "Missing release workspace lockfile."
[[ ! -e "$NEW_API/.env" ]] || die "Release includes a tracked .env. Do not deploy."
chown -R "$OWNER:$(id -gn "$OWNER")" "$RELEASE"
chmod 0755 "$RELEASE" "$WORKSPACE" "$WORKSPACE/apps" "$WORKSPACE/apps/web"
echo "Building $SHA before stopping the running API..."
(
  umask 022
  cd "$WORKSPACE"
  as_owner pnpm install --frozen-lockfile
  as_owner env DATABASE_URL=mysql://compile:compile@127.0.0.1:3306/blink_ci pnpm --dir apps/api exec prisma validate
  as_owner env DATABASE_URL=mysql://compile:compile@127.0.0.1:3306/blink_ci pnpm --dir apps/api exec prisma generate
  as_owner pnpm --dir apps/api run build
  # The signed package lives under a protected service directory. Copy only
  # the three public release assets into an isolated, build-local directory
  # rather than granting the unprivileged build user access to /var/lib/blink.
  ANDROID_DIR=
  if [[ -e /var/lib/blink/android-release/current ]]; then
    ANDROID_SOURCE=$(realpath -e /var/lib/blink/android-release/current)
    [[ "$ANDROID_SOURCE" == /var/lib/blink/android-release/releases/* ]] ||
      die "Unexpected staged Android release path."
    ANDROID_DIR=$(mktemp -d "$WORKSPACE/.android-stage.XXXXXXXX")
    trap 'rm -rf -- "$ANDROID_DIR"' EXIT
    chown "$OWNER:$(id -gn "$OWNER")" "$ANDROID_DIR"
    for asset in blink-android.apk blink-android.apk.sha256 blink-android.json; do
      [[ -f "$ANDROID_SOURCE/$asset" && ! -L "$ANDROID_SOURCE/$asset" ]] ||
        die "Missing or invalid Android release asset: $asset"
      install -m 0600 -o "$OWNER" -g "$(id -gn "$OWNER")" "$ANDROID_SOURCE/$asset" "$ANDROID_DIR/$asset"
    done
  fi
  as_owner env VITE_API_URL="$API" BLINK_ANDROID_RELEASE_DIR="$ANDROID_DIR" pnpm --dir apps/web run build
)
[[ -f "$NEW_API/dist/main.js" && -f "$WORKSPACE/apps/web/dist/index.html" ]] ||
  die "Build output missing."
chmod -R a+rX "$WORKSPACE/apps/web/dist"
# The service may run under a dedicated account; never change existing media ownership.
SVC_USER=$(systemctl show "$SERVICE" -p User --value)
SVC_USER="${SVC_USER:-root}"
SVC_GROUP=$(systemctl show "$SERVICE" -p Group --value)
SVC_GROUP="${SVC_GROUP:-$(id -gn "$SVC_USER")}"
install -d -m 0750 -o "$SVC_USER" -g "$SVC_GROUP" /var/lib/blink/media
for name in uploads inbox-storage reels-storage task-media; do
  [[ ! -e "$NEW_API/$name" && ! -L "$NEW_API/$name" ]] ||
    die "Release unexpectedly contains tracked $name data."
  if [[ -d "$OLD_API/$name" ]]; then
    source=$(realpath -e "$OLD_API/$name")
  elif [[ -d "/var/lib/blink/media/$name" ]]; then
    source=$(realpath -e "/var/lib/blink/media/$name")
  else
    source="/var/lib/blink/media/$name"
    install -d -m 0750 -o "$SVC_USER" -g "$SVC_GROUP" "$source"
  fi
  case "$source" in /var/lib/blink/*|"$ROOT"/*) ;; *) die "Unexpected media location: $source";; esac
  ln -s "$source" "$NEW_API/$name"
  printf '%s -> %s\n' "$name" "$source" >> "$BACKUP/media-paths.txt"
done
printf '%s\n' "$OLD" > "$BACKUP/previous-release.txt"
cp -p "$ENV_FILE" "$BACKUP/api.env"
chmod 0600 "$BACKUP/api.env"
# On error after stopping the service, revert only the release and environment.
# The migration is additive; never automatically restore a production database.
STOPPED=0
ACTIVATED=0
rollback(){
  local rc=$?
  if (( STOPPED )); then
    echo "Deployment failed; restoring previous release and environment." >&2
    if (( ACTIVATED )); then
      ln -s "$OLD" "$CURRENT.rollback-$$"
      mv -Tf "$CURRENT.rollback-$$" "$CURRENT"
    fi
    cp -p "$BACKUP/api.env" "$ENV_FILE"
    systemctl restart "$SERVICE" || true
  fi
  echo "Backup: $BACKUP. Check logs: journalctl -u $SERVICE -n 80 --no-pager" >&2
  exit "$rc"
}
trap rollback ERR
echo "Taking consistent database and media backup. Only Blink API is stopped."
STOPPED=1
systemctl stop "$SERVICE"
mariadb-dump --single-transaction --quick --routines --events --triggers --hex-blob \
  --databases "$DB" | gzip -c > "$BACKUP/blink_db.sql.gz"
gzip -t "$BACKUP/blink_db.sql.gz"
tar --dereference -czf "$BACKUP/media.tar.gz" -C "$NEW_API" uploads inbox-storage reels-storage task-media
tar -tzf "$BACKUP/media.tar.gz" >/dev/null
chmod 0600 "$BACKUP/blink_db.sql.gz" "$BACKUP/media.tar.gz"
echo "Synchronizing schema (no destructive acceptance flag)..."
node --env-file="$ENV_FILE" -e '
  const { spawnSync } = require("node:child_process");
  const result = spawnSync("pnpm", ["exec","prisma","db","push","--skip-generate"], {
    cwd: process.argv[1], env: process.env, stdio: "inherit"
  });
  process.exit(result.status === 0 ? 0 : 1);
' "$NEW_API"
# Preserve all other systemd variables (database credentials, TURN, etc.).
# Rotate the exposed JWT on this initial migration when requested.
python3 - "$ENV_FILE" "${BLINK_ROTATE_JWT:-NO}" <<'PY'
import os, re, secrets, sys, tempfile
path, rotate = sys.argv[1:]
with open(path, encoding="utf-8") as f:
    lines=f.read().splitlines()
updates={
    "CORS_ORIGINS":"https://techninxa.com,https://www.techninxa.com,https://blink.techninxa.com",
    "WEB_APP_URL":"https://techninxa.com",
    "BIND_HOST":"127.0.0.1",
    "PORT":"3000",
}
if rotate == "YES":
    updates["JWT_SECRET"]=secrets.token_hex(48)
seen=set()
out=[]
for line in lines:
    m=re.match(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=",line)
    if m and m.group(1) in updates:
        key=m.group(1)
        if key not in seen:
            out.append(f'{key}="{updates[key]}"')
            seen.add(key)
    else:
        out.append(line)
for key,val in updates.items():
    if key not in seen:
        out.append(f'{key}="{val}"')
st=os.stat(path)
fd,tmp=tempfile.mkstemp(dir=os.path.dirname(path))
with os.fdopen(fd,"w",encoding="utf-8") as f:
    f.write("\n".join(out)+"\n")
os.chmod(tmp,0o600)
os.chown(tmp,st.st_uid,st.st_gid)
os.replace(tmp,path)
PY
ln -s "$RELEASE" "$CURRENT.next-$$"
mv -Tf "$CURRENT.next-$$" "$CURRENT"
ACTIVATED=1
systemctl restart "$SERVICE"
ready=0
for attempt in $(seq 1 30); do
  if curl -fsS --max-time 4 http://127.0.0.1:3000/health/ready >"$BACKUP/readiness.json"; then
    ready=1; break
  fi
  sleep 2
done
[[ "$ready" == 1 ]] || { echo "API readiness failed" >&2; false; }
curl -fsS --max-time 15 -H 'Host: techninxa.com' http://127.0.0.1:8080/ >/dev/null
curl -fsS --max-time 15 -H 'Host: techninxa.com' http://127.0.0.1:8080/app/download/ | grep -q 'Blink for Android'
curl -fsS --max-time 15 -H 'Host: api.techninxa.com' http://127.0.0.1:8081/health/ready >/dev/null
STOPPED=0
trap - ERR
echo "Local deployment successful: $SHA"
echo "Protected backup: $BACKUP"
echo "Current release: $(readlink "$CURRENT")"
echo "Public HTTPS verification (requires Cloudflare routes/DNS):"
if curl -fsS --max-time 15 "$SITE/" >/dev/null && curl -fsS --max-time 15 "$API/health/ready"; then
  echo; echo "Public HTTPS checks passed."
else
  echo "Local release is healthy; public DNS/tunnel checks need attention." >&2
fi
