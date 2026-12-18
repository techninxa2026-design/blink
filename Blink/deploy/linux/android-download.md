# Blink official Android APK distribution

The public homepage shows a lightweight QR code pointing to
https://techninxa.com/app/download/. The page is static, canonical and indexed;
it remains helpful before a signed release is staged. No third-party SDK or
remote QR service is used. The APK is not committed to Git.

## First signed release

Configure signing in the maintained Android repository:
https://github.com/techninxa2026-design/blink-andrid-app/blob/main/RELEASE_ANDROID.md

Run its signed Android release workflow on main, install the draft APK on a
physical Android device and test the key flows. Publish the release only when
those checks pass. Keep the signing certificate fingerprint and signing key
backed up. Do not put the private keystore on the web server.

## Publish on Blink's existing Kali host

Install the APK verification tools if not already installed:

    sudo apt install apksigner aapt

From /var/www/blink/repo, fetch main and extract the staging helper:

    git fetch origin main
    git show origin/main:Blink/deploy/linux/stage-android-release.sh > /tmp/blink-stage-android.sh
    bash -n /tmp/blink-stage-android.sh

Stage the exact published tag (change the tag on each release) with the
SHA-256 fingerprint of the permanent public signing certificate:

    sudo bash /tmp/blink-stage-android.sh android-v1.0.0-1 CERTIFICATE_SHA256

The helper downloads immutable assets, validates release metadata, checksum,
APK signature, application ID, label, non-debuggable status and version;
it refuses downgrades or certificate changes. It stages outside the app repo
at /var/lib/blink/android-release/releases and atomically switches current.

Then use the existing deployment process:

    git show origin/main:Blink/deploy/linux/deploy-existing.sh > /tmp/blink-deploy.sh
    bash -n /tmp/blink-deploy.sh
    sudo env PATH="$PATH" bash /tmp/blink-deploy.sh

The build copies the approved APK into the immutable web dist directory and
enables the direct download link. If no APK has been staged, it instead
displays the not-yet-available message. Failed integrity checks abort the build
before the running API is stopped. Existing login, SEO, database and media
deployment logic is retained.

Verify after deployment:

    curl -fsS https://techninxa.com/app/download/ | grep 'Download Blink APK'
    curl -fI https://techninxa.com/app/download/blink-android.apk
    curl -fsS https://techninxa.com/app/download/blink-android.apk.sha256
    curl -fsS https://api.techninxa.com/health/ready

Scan the QR on a physical device and install the APK to complete verification.
On a subsequent release, increase the Android pubspec build number before
running the workflow. Stage the new immutable release and deploy again. If a
staging/deployment fails, the previously activated web release is unchanged.
