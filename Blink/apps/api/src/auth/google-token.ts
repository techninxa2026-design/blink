import { UnauthorizedException, ServiceUnavailableException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createPublicKey, type JsonWebKey } from 'node:crypto';
import { isEmail } from 'class-validator';

type Claims = { sub?: unknown; email?: unknown; email_verified?: unknown; hd?: unknown;
  name?: unknown; picture?: unknown; exp?: unknown; iat?: unknown; azp?: unknown; aud?: unknown };
export type GoogleProfile = { subject: string; email: string; name: string; picture: string | null; authoritative: boolean };

export class GoogleTokenVerifier {
  private certs: Record<string, string> = {};
  private expires = 0;
  private pending?: Promise<void>;
  constructor(private readonly jwt: JwtService) {}

  private async loadCerts() {
    try {
      const response = await fetch('https://www.googleapis.com/oauth2/v3/certs', { signal: AbortSignal.timeout(5000), redirect: 'error' });
      if (!response.ok) throw Error('Certificate fetch failed');
      const data: unknown = await response.json();
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid certificates');
      const keys = (data as {keys?: unknown}).keys;
      if (!Array.isArray(keys)) throw Error('Missing signing keys');
      const entries: [string,string][] = [];
      for (const key of keys as (JsonWebKey & {kid?: string; alg?: string; use?: string})[]) {
        if (key.kty !== 'RSA' || key.alg !== 'RS256' || key.use !== 'sig' || typeof key.kid !== 'string') continue;
        const pem = createPublicKey({key,format:'jwk'}).export({type:'spki',format:'pem'}).toString();
        entries.push([key.kid,pem]);
      }
      if (!entries.length) throw Error('Missing signing keys');
      this.certs = Object.fromEntries(entries);
      const maxAge = Number(response.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1] ?? '60');
      this.expires = Date.now() + Math.max(0, Math.min(maxAge, 86400)) * 1000;
    } catch { throw new ServiceUnavailableException('Google sign-in is temporarily unavailable.'); }
  }

  async verify(token: string, clientId: string): Promise<GoogleProfile> {
    let header: { alg?: string; kid?: string };
    try {
      const parts = token.split('.');
      if (parts.length !== 3) throw Error('Invalid token');
      header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(header.kid)) throw Error('Invalid header');
    } catch { throw new UnauthorizedException('Invalid Google credential.'); }
    if (Date.now() >= this.expires) {
      if (!this.pending) this.pending = this.loadCerts().finally(() => { this.pending = undefined; });
      await this.pending;
    }
    const cert = Object.hasOwn(this.certs, header.kid!) ? this.certs[header.kid!] : undefined;
    if (!cert) throw new UnauthorizedException('Google credential signing key is not available. Try again.');
    let claims: Claims;
    try {
      claims = await this.jwt.verifyAsync<Claims>(token, { secret: cert, algorithms: ['RS256'], audience: clientId,
        issuer: ['accounts.google.com', 'https://accounts.google.com'], clockTolerance: 5 });
    } catch { throw new UnauthorizedException('Invalid or expired Google credential.'); }
    const now = Math.floor(Date.now()/1000);
    if (typeof claims.exp !== 'number' || claims.exp <= now ||
        typeof claims.iat !== 'number' || claims.iat > now + 5 ||
        claims.aud !== clientId || (claims.azp !== undefined && claims.azp !== clientId) ||
        typeof claims.sub !== 'string' || !/^[0-9]{1,128}$/.test(claims.sub) ||
        claims.email_verified !== true || typeof claims.email !== 'string') {
      throw new UnauthorizedException('Google account verification failed.');
    }
    const email = claims.email.trim().toLowerCase();
    if (email.length > 191 || !isEmail(email)) throw new UnauthorizedException('Google account email is not supported.');
    const rawName = typeof claims.name === 'string' ? claims.name.trim().slice(0,80) : '';
    const name = rawName.length >= 2 ? rawName : 'Blink member';
    let picture: string | null = null;
    if (typeof claims.picture === 'string' && claims.picture.length <= 2048) {
      try {
        const url = new URL(claims.picture);
        if (url.protocol === 'https:' && !url.port && !url.username && !url.password &&
          /(^|\.)googleusercontent\.com$/i.test(url.hostname)) picture = url.href;
      } catch { /* Optional picture, never trust an arbitrary URL. */ }
    }
    return { subject: claims.sub, email, name, picture,
      authoritative: email.endsWith('@gmail.com') || (typeof claims.hd === 'string' && claims.hd.length > 0) };
  }
}
