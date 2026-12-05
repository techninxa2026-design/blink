import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';

const project = 'blink-e9fe0';
const webClient = '552668166392-rb8ri7neueob8vgcq1q9maldbbmn32a2.apps.googleusercontent.com';
type Claims = { aud?: string; iss?: string; sub?: string; firebase?: { sign_in_provider?: string }; email_verified?: boolean; email?: string };
function claims(token: string): Claims {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as Claims;
}

export async function exchangeGoogleCredential(credential: string, apiKey: string) {
  // Only the configured Google OAuth audience is accepted. This preliminary
  // decode is not authentication: Firebase validates the actual credential.
  try {
    if (claims(credential).aud !== webClient) throw new Error('audience');
  } catch { throw new UnauthorizedException('Invalid Google credential.'); }
  let response: Response;
  try {
    response = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=' + encodeURIComponent(apiKey), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        postBody: new URLSearchParams({ id_token: credential, providerId: 'google.com' }).toString(),
        requestUri: 'https://techninxa.com/',
        returnSecureToken: true,
      }),
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    });
  } catch { throw new ServiceUnavailableException('Google sign-in is temporarily unavailable.'); }
  if (response.status === 429 || response.status >= 500) throw new ServiceUnavailableException('Google sign-in is temporarily unavailable.');
  if (!response.ok) throw new UnauthorizedException('Google sign-in failed. Please select your Google account again.');
  // This token was obtained directly from Firebase over HTTPS, never from an
  // untrusted client. Restrict the exchange to our project and Google provider.
  try {
    const result = await response.json() as { idToken: string; localId: string; email: string; emailVerified: boolean; displayName?: string; photoUrl?: string; needConfirmation?: boolean };
    const token = claims(result.idToken);
    if (result.needConfirmation || token.aud !== project || token.iss !== 'https://securetoken.google.com/' + project ||
        token.firebase?.sign_in_provider !== 'google.com' || token.sub !== result.localId ||
        token.email_verified !== true || result.emailVerified !== true || !token.email ||
        token.email !== result.email || !result.localId || result.localId.length > 128) throw new Error('identity');
    const email = token.email.trim().toLowerCase();
    if (email.length > 254 || !email.includes('@')) throw new Error('email');
    return { uid: result.localId, email, name: (result.displayName || email.split('@')[0]).trim().slice(0, 80) || 'Blink user', picture: result.photoUrl };
  } catch { throw new UnauthorizedException('Google did not return a verified account.'); }
}
