# Blink security release blockers — 2 December 2026

## Public repository contains tracked secrets

The `Blink/apps/api/.env` file is tracked by Git in the **public** repository and includes nonempty `JWT_SECRET` and `DATABASE_URL`. Even though `Blink/.gitignore` ignores `**/.env`, tracked files remain visible and part of historical commits.

**Immediate actions for the server owner:**
1. Back up and verify current database and uploads before changing a hosted checkout.
2. Provision `DATABASE_URL`, `JWT_SECRET`, and recovery email settings through secure server environment configuration or an untracked server-only .env.
3. Generate a completely new, high-entropy JWT secret and rotate database passwords when feasible, updating the running API environment. Rotating JWT_SECRET invalidates existing sessions.
4. When the deployment no longer relies on the tracked .env, remove it from Git tracking with `git rm --cached Blink/apps/api/.env` at the repository root, commit the removal, and leave a credential-free `.env.example`.
5. Invalidate/rotate every credential historically present in the file. Deleting the file from the latest commit does **not** erase secrets in Git history; consider coordinated historical purge if needed, with collaborators, after secrets are rotated.
6. Enable repository secret scanning and push protection.

**Do not delete the tracked file from a live server without migrating its environment first.** A normal Git checkout can remove files that disappear from the repository; the running NestJS API would fail to load JWT_SECRET or DATABASE_URL.

## Personal media tracked in Git

The public source tree also contains `Blink/apps/api/uploads/`, `Blink/apps/api/inbox-storage/inbox-media/` and `Blink/apps/api/inbox-storage/inbox-private/` binary files. They may contain personal media; do not upload private user files into a public Git repository.

Before untracking these paths, back up and move media into durable, access-controlled storage outside source checkout; update configuration/path handling; verify all media links and database records; only then remove from tracking and assess Git history purge. Never remove media files merely to clean Git when they are the only existing copies.

## Other release conditions

- Password recovery requires Resend environment configuration and verified sender domain.
- Rate limiting by source IP/reverse proxy and abuse monitoring still need production review.
- Android release signing still needs a protected production keystore; a debug-signed release is unsuitable for publishing.
- Real device/real accounts/network tests must be executed before declaring feature parity certified.

This document contains no credential values or secret material.
