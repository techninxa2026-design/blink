# Blink Google sign-in
Web uses Google's official Identity Services button, Android uses Google Sign-In
with the Web client ID as its server audience, and the API exchanges the Google
credential using Firebase Authentication REST. No service account private key is
required. Existing JWT access/refresh tokens remain the application session.
Set FIREBASE_WEB_API_KEY to the Blink Firebase Web API key in the API environment.
Never log Google credentials or Firebase tokens. Set the variable before enabling
the production feature. Google branding review remains separate.
New users must supply their real phone number and accept the terms. Existing
accounts require password confirmation on first link. Google avatars are imported
to the existing upload storage when available; user-customized photos are retained.
Deploy the additive Prisma schema before starting the updated API.
Test existing sign-in, first Google registration, first account linking,
duplicate phone/email, invalid token, cross-project token and repeat login.
