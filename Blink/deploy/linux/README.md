# Deploy Blink Web + API on the existing Kali Linux server

Target: https://techninxa.com (Web), https://api.techninxa.com (API), existing local Nginx origins 127.0.0.1:8080 and 127.0.0.1:8081. API loopback 127.0.0.1:3000; MariaDB blink_db on 3306. This is a data-preserving upgrade, not a fresh installation.

The script requires /var/www/blink/repo, /var/www/blink/current -> releases/*, blink-api.service configured with a current-relative WorkingDirectory and EnvironmentFile=/etc/blink/api.env, and Nginx serving current/.../apps/web/dist. It intentionally refuses to modify unfamiliar service layouts or other domains.

**Do not git pull the old worktree:** the new source removes historically committed secrets and media. The script fetches and archives a new clean release, without changing existing checkout or media.

Run as your regular Kali user:

```bash
cd /var/www/blink/repo
git fetch origin main
git show origin/main:Blink/deploy/linux/deploy-existing.sh > /tmp/blink-deploy.sh
bash -n /tmp/blink-deploy.sh
sudo env PATH="$PATH" BLINK_ROTATE_JWT=YES bash /tmp/blink-deploy.sh
```

Initial rotation is important because the previous repository publicly tracked a JWT secret. It signs all users out. On later deployments omit BLINK_ROTATE_JWT=YES. Never expose a database password, JWT, or Cloudflare token.

The script builds before downtime, checks the target DB, uses existing media locations, takes a protected MariaDB and media backup, applies Prisma db push **without** --accept-data-loss or --force-reset, atomically switches current, restarts only blink-api, checks the database-aware health endpoint and both local Nginx origins. On failure after service shutdown it restores the previous release and environment. No automatic database restore (avoid losing new production writes). Do not delete any old releases while media-paths.txt references them.

## Public Cloudflare routes

Keep the existing tunnel; ensure both public hostname routes use the local Nginx origins. Do not expose the database or Nest directly:
- techninxa.com -> http://127.0.0.1:8080
- api.techninxa.com -> http://127.0.0.1:8081

Set DNS for each hostname to the tunnel via Cloudflare's Published application routes. Optional www/blink aliases must point to the Web origin, if desired. Do not overwrite an unrelated active website without confirming the apex should be Blink.

Existing Nginx must support SPA fallback and /socket.io/ WebSocket upgrades at the API origin, preserve Range headers for video, and allow appropriate upload sizes. No Nginx config or Cloudflare credentials are overwritten by the deploy script.

## Email recovery

Set RESEND_API_KEY and BLINK_RESET_FROM_EMAIL privately in /etc/blink/api.env after verifying the sender domain, then restart blink-api.service. Until configured the recovery API returns 503. No credentials are embedded in builds.

## Acceptance

```bash
systemctl is-active blink-api mariadb nginx cloudflared
curl -fsS http://127.0.0.1:3000/health/ready
curl -fsS -H 'Host: api.techninxa.com' http://127.0.0.1:8081/health/ready
curl -fsSI https://techninxa.com
curl -fsS https://api.techninxa.com/health/ready
```

Use two real test accounts to check login, public/private media, Inbox, friend requests, BP wallet, creator tasks, notifications, and calling. Real TURN and recovery email delivery require their own configuration. The script does not create new production credentials or delete your data.

If the preflight refuses to proceed, inspect the service and root without displaying environment values:
```bash
readlink -f /var/www/blink/current
systemctl show blink-api -p User -p WorkingDirectory -p ExecStart -p EnvironmentFiles
sudo nginx -T 2>/dev/null | grep -E 'listen .*808[01]|server_name|root .*blink'
```
