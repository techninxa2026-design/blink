# Blink account recovery (Web & Android)

The single-use recovery flow is shared by Web and Flutter Android:
- POST /auth/password/request with { "email": "user@example.com" }
- POST /auth/password/reset with { "email": "user@example.com", "code": "12345678", "newPassword": "at-least-8-chars" }

Configure **in the API server environment**, never inside Web or Flutter:
- RESEND_API_KEY: your Resend transactional email API key
- BLINK_RESET_FROM_EMAIL: verified sender, for example Blink <noreply@your-domain.example>

Verify the sender domain with your email provider. Restart API after changing its environment.
Run Prisma schema synchronization against the production database **before** restarting the new API:
```sh
cd /var/www/blink/repo/Blink
pnpm install --frozen-lockfile
pnpm --dir apps/api exec prisma generate
pnpm --dir apps/api exec prisma db push
pnpm --dir apps/api build
pnpm --dir apps/web build
```

Use a **database backup before schema changes**. Actual deployment service/restart commands depend on your server configuration; do not delete existing data.

Codes are 8 digits, valid for 15 minutes, single-use, max five attempts, at most four issued per hour per account and one every 90 seconds. Response does not confirm account existence. A successful reset invalidates previously issued login JWTs via sessionVersion. Reset emails are accepted by Resend via its HTTPS API; delivery requires valid live credentials.

Security acceptance: unknown-email neutrality, absent mail configuration -> 503, expired/incorrect/reused codes -> 400, concurrency and attempt caps, previous JWT -> 401, successful login from Web and Android, abuse rate limits at edge/IP layer, sender reputation/delivery, SMTP failures and cross-device reset.

CI only builds static code and unit tests; physical device, real email delivery and live database end-to-end checks must be completed before production release.
