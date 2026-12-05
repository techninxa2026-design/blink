import { jest } from '@jest/globals';
import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { exchangeGoogleCredential } from './google-identity';

const audience = '552668166392-rb8ri7neueob8vgcq1q9maldbbmn32a2.apps.googleusercontent.com';
const project = 'blink-e9fe0';
function token(claims: object) {
  return 'e30.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.fixture';
}
const credential = token({ aud: audience });
function result(overrides: object = {}, claims: object = {}) {
  return {
    localId: 'firebase-uid', email: 'user@example.com', emailVerified: true,
    displayName: 'Test User',
    idToken: token({ aud: project, iss: 'https://securetoken.google.com/' + project,
      sub: 'firebase-uid', firebase: { sign_in_provider: 'google.com' },
      email_verified: true, email: 'user@example.com', ...claims }),
    ...overrides,
  };
}
describe('Google credential exchange', () => {
  afterEach(() => jest.restoreAllMocks());
  it('takes identity only from a successful Firebase response', async () => {
    const fetcher = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(result())));
    await expect(exchangeGoogleCredential(credential, 'test-key')).resolves.toMatchObject({
      uid: 'firebase-uid', email: 'user@example.com', name: 'Test User',
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('rejects a mismatched Google audience before sending a request', async () => {
    const fetcher = jest.spyOn(globalThis, 'fetch');
    await expect(exchangeGoogleCredential(token({ aud: 'wrong' }), 'test-key')).rejects.toThrow(UnauthorizedException);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('rejects invalid Google credentials rejected by Firebase', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 400 }));
    await expect(exchangeGoogleCredential(credential, 'test-key')).rejects.toThrow(UnauthorizedException);
  });
  it.each([
    [{ emailVerified: false }, {}],
    [{ needConfirmation: true }, {}],
    [{}, { aud: 'other-project' }],
    [{}, { iss: 'https://securetoken.google.com/other-project' }],
    [{}, { sub: 'different-user' }],
    [{}, { firebase: { sign_in_provider: 'password' } }],
    [{}, { email_verified: false }],
    [{}, { email: 'different@example.com' }],
  ])('rejects incomplete or mismatched verified identity', async (overrides, claims) => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(result(overrides, claims))));
    await expect(exchangeGoogleCredential(credential, 'test-key')).rejects.toThrow(UnauthorizedException);
  });
  it('fails closed on upstream service errors', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 503 }));
    await expect(exchangeGoogleCredential(credential, 'test-key')).rejects.toThrow(ServiceUnavailableException);
  });
});
