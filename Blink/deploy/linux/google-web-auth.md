# Enable Google sign-in for Blink Web

This integration uses Google Identity Services with the existing Web OAuth client from project blink-e9fe0. It verifies Google's signed ID token on the NestJS server and issues existing Blink JWT sessions. It does not use Firebase Authentication sessions or require an Admin SDK/service account, OAuth client secret or Firebase API key. No Android source changes.

1. In Google Auth Platform > Clients, select the existing Web client `552668166392-rb8ri7neueob8vgcq1q9maldbbmn32a2.apps.googleusercontent.com`. Verify Authorized JavaScript origins contains exactly `https://techninxa.com` (no trailing slash). The popup callback does not require a redirect URI. Ensure app publishing and branding are appropriate.
2. Deploy the merged release first. The additive GoogleIdentity table is created by the existing safe schema sync. The feature is disabled when GOOGLE_WEB_CLIENT_ID is unset.
3. Add `GOOGLE_WEB_CLIENT_ID=552668166392-rb8ri7neueob8vgcq1q9maldbbmn32a2.apps.googleusercontent.com` to protected `/etc/blink/api.env`; restart blink-api. Extend the existing Nginx auth login/register rate limit to include google in both relevant listeners; validate and reload Nginx. Do not expose the API's direct port.
4. Check GET https://api.techninxa.com/auth/google/config returns the expected public client ID. Test invalid credentials, new account with unique phone, repeat login, existing account linking with correct and incorrect password, avatar, cancel and ordinary email login.
5. Remove the environment variable and restart to disable. Existing password authentication remains available; Google-created accounts can set a password using Blink's verified email recovery.

Google does not supply phone numbers. New accounts require a unique phone number (format validation, not SMS verification). Existing email matches require the Blink password before linking; Google sub is the stable identity. Non-Gmail, non-Workspace addresses require existing verified-by-password Blink accounts. Google credentials are not stored in browser storage or database. Optional image import can fail without blocking sign-in.
