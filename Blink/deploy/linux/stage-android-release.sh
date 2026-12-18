#!/usr/bin/env bash
# Run after publishing the signed Android GitHub release and testing on a device.
set -Eeuo pipefail
umask 022
[[ $EUID -eq 0 ]] || { echo "Run using sudo." >&2; exit 1; }
tag=${1:?Usage: stage-android-release.sh android-vVERSION-BUILD CERT_SHA256}
expected=${2:?Permanent release certificate SHA-256 is required}
[[ "$tag" =~ ^android-v[0-9]+\.[0-9]+\.[0-9]+-[0-9]+$ ]]
expected=$(printf '%s' "$expected" | tr -d ':[:space:]' | tr '[:upper:]' '[:lower:]')
[[ "$expected" =~ ^[0-9a-f]{64}$ ]]
for cmd in curl python3 sha256sum apksigner aapt flock; do
  command -v "$cmd" >/dev/null || { echo "Missing command: $cmd" >&2; exit 1; }
done
exec 9>/run/lock/blink-android-stage.lock
flock -n 9
root=/var/lib/blink/android-release
install -d -m 0755 "$root" "$root/releases"
temp=$(mktemp -d "$root/releases/.stage.XXXXXXXX")
trap 'rm -rf -- "$temp"' EXIT
base="https://github.com/techninxa2026-design/blink-andrid-app/releases/download/$tag"
for filename in blink-android.apk blink-android.apk.sha256 blink-android.json; do
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
    --max-time 600 --max-filesize 250000000 --retry 2 "$base/$filename" -o "$temp/$filename"
done
python3 - "$temp" "$tag" <<'PY'
import hashlib, json, pathlib, re, sys
folder, tag = pathlib.Path(sys.argv[1]), sys.argv[2]
meta = json.loads((folder / 'blink-android.json').read_text())
assert meta['package'] == 'com.techinxa.blink_android'
assert isinstance(meta['version'], str) and re.fullmatch(r'\d+\.\d+\.\d+', meta['version'])
assert type(meta['build']) is int and meta['build'] > 0
assert tag == f"android-v{meta['version']}-{meta['build']}"
assert re.fullmatch(r'[0-9a-f]{40}', meta['commit'])
apk = folder / 'blink-android.apk'
assert 0 < apk.stat().st_size == meta['size'] <= 250_000_000
with apk.open('rb') as stream:
    digest = hashlib.file_digest(stream, 'sha256').hexdigest()
assert digest == meta['sha256']
assert (folder / 'blink-android.apk.sha256').read_text().strip() == digest + '  blink-android.apk'
print('APK metadata and checksum verified.')
PY
details=$(apksigner verify --verbose --print-certs "$temp/blink-android.apk")
# Older build-tools report "Signer #1"; newer versions prefix the signature scheme.
# Require exactly one signer and every reported certificate to match our pinned digest.
actual=$(printf '%s\n' "$details" | awk '/^(Signer #[0-9]+|V[0-9]+(\.[0-9]+)? Signer( #[0-9]+)?:?) certificate SHA-256 digest: / { print $NF }' | tr '[:upper:]' '[:lower:]' | sort -u)
[[ "$actual" == "$expected" ]] && grep -qx 'Number of signers: 1' <<< "$details" || { echo 'Unexpected APK signing certificate or signer count' >&2; exit 1; }
badging=$(aapt dump badging "$temp/blink-android.apk")
grep -q "^package: name='com.techinxa.blink_android'" <<< "$badging"
grep -q "^application-label:'Blink'" <<< "$badging"
if grep -q '^application-debuggable' <<< "$badging"; then
  echo 'Refusing a debuggable APK' >&2; exit 1
fi
version_build=${tag#android-v}
version=${version_build%-*}
build=${version_build##*-}
package_line=$(grep '^package:' <<< "$badging")
[[ "$package_line" == *"versionCode='$build'"* && "$package_line" == *"versionName='$version'"* ]]
# Prevent accidental downgrade, certificate changes and overwriting a staged version.
if [[ -e "$root/current/blink-android.json" ]]; then
  previous=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["build"])' "$root/current/blink-android.json")
  [[ "$build" -gt "$previous" ]] || { echo "APK build must increase (current: $previous)." >&2; exit 1; }
  [[ "$(cat "$root/current/certificate.sha256")" == "$expected" ]] || { echo 'Release certificate changed' >&2; exit 1; }
fi
[[ ! -e "$root/releases/$tag" ]]
printf '%s\n' "$expected" > "$temp/certificate.sha256"
chmod 0755 "$temp"
chmod 0644 "$temp/"*
mv "$temp" "$root/releases/$tag"
ln -s "$root/releases/$tag" "$root/current.next-$$"
mv -Tf "$root/current.next-$$" "$root/current"
echo "Staged signed APK: $tag. Now run the normal Blink web deployment."
