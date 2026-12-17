import { Injectable, ConflictException, UnauthorizedException, ServiceUnavailableException, HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import { GoogleSignInDto } from './dto/google-sign-in.dto';
import { GoogleTokenVerifier } from './google-token';

// Resolve the compiled CommonJS media path only when accessing the filesystem.
const uploadDir = () => join(__dirname, '..', '..', 'uploads');
@Injectable()
export class GoogleAuthService {
  private readonly verifier: GoogleTokenVerifier;
  private readonly attempts = new Map<string, { count: number; until: number }>();
  constructor(private readonly prisma: PrismaService, private readonly auth: AuthService,
      private readonly config: ConfigService, jwt: JwtService) {
    this.verifier = new GoogleTokenVerifier(jwt);
  }
  clientId() { return this.config.get<string>('GOOGLE_WEB_CLIENT_ID')?.trim() || ''; }

  // Rate-limit costly linking/registration operations per verified identity and email.
  private limit(key: string) {
    const now = Date.now();
    for (const [k,v] of this.attempts) if (v.until <= now) this.attempts.delete(k);
    const entry = this.attempts.get(key);
    if ((entry?.count ?? 0) >= 5 || (!entry && this.attempts.size >= 10000))
      throw new HttpException('Too many attempts. Try again in 15 minutes.', HttpStatus.TOO_MANY_REQUESTS);
    this.attempts.set(key, { count: (entry?.count ?? 0) + 1, until: entry?.until ?? now + 900000 });
  }

  // Import a bounded, non-redirecting Google avatar into Blink's existing media store.
  // Failure is optional: Google authentication itself must still work.
  private async importPicture(url: string | null): Promise<string | null> {
    if (!url) return null;
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(4000) });
      if (!response.ok || !response.body) return null;
      const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
      try {
        while (true) {
          const {done,value} = await reader.read(); if (done) break;
          size += value.length; if (size > 512*1024) { await reader.cancel(); return null; }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      const data = Buffer.concat(chunks);
      const type = response.headers.get('content-type')?.split(';')[0];
      const ext = type === 'image/jpeg' && data[0] === 255 && data[1] === 216 && data[2] === 255 ? 'jpg' :
        type === 'image/png' && data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? 'png' :
        type === 'image/webp' && data.toString('ascii',0,4) === 'RIFF' && data.toString('ascii',8,12) === 'WEBP' ? 'webp' : null;
      if (!ext) return null;
      const key = randomUUID()+'.'+ext;
      await mkdir(uploadDir(), { recursive: true });
      await writeFile(join(uploadDir(),key), data, { flag: 'wx' });
      return key;
    } catch { return null; }
  }
  async signIn(dto: GoogleSignInDto) {
    const clientId = this.clientId();
    if (!clientId) throw new ServiceUnavailableException('Google sign-in is not enabled.');
    const profile = await this.verifier.verify(dto.credential, clientId);
    const linked = await this.prisma.googleIdentity.findUnique({ where: {subject:profile.subject}, include: {user:true} });
    if (linked) return this.auth.issueSession(linked.user);
    const existing = await this.prisma.user.findUnique({ where: { email: profile.email } });
    if (existing && !dto.password) return { next: 'link', email: profile.email };
    if (!existing && !profile.authoritative) throw new UnauthorizedException('Use a Gmail or Google Workspace account to register, or register with Blink first and link Google using your Blink password.');
    if (!existing && !dto.phoneNumber) return { next: 'phone', name: profile.name, email: profile.email };
    this.limit(profile.email);
    if (existing && !(await bcrypt.compare(dto.password!, existing.passwordHash)))
      throw new UnauthorizedException('Incorrect Blink password. Your accounts have not been linked.');
    const avatarKey = (!existing || !existing.avatarKey) ? await this.importPicture(profile.picture) : null;
    let user;
    try {
      user = await this.prisma.$transaction(async tx => {
        if (existing) {
          // Password resets invalidate a concurrent linking attempt.
          const claimed = await tx.user.updateMany({where:{id:existing.id, passwordHash:existing.passwordHash, sessionVersion:existing.sessionVersion},
            data: {updatedAt: new Date()}});
          if (claimed.count !== 1) throw new UnauthorizedException('Account changed. Sign in again.');
          await tx.googleIdentity.create({data:{subject:profile.subject,userId:existing.id}});
          if (avatarKey) await tx.user.updateMany({where:{id:existing.id,avatarKey:null},data:{avatarKey}});
          return tx.user.findUniqueOrThrow({where:{id:existing.id}});
        }
        return tx.user.create({data:{name:profile.name,email:profile.email,phoneNumber:dto.phoneNumber!,
          passwordHash:await bcrypt.hash(randomBytes(32).toString('hex'),12),avatarKey,
          googleIdentity:{create:{subject:profile.subject}}}});
      });
    } catch (error) {
      if (avatarKey) await unlink(join(uploadDir(),avatarKey)).catch(()=>undefined);
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('This phone number or account is already registered or linked. Check your details and try again.');
      throw error;
    }
    if (avatarKey && user.avatarKey !== avatarKey) await unlink(join(uploadDir(),avatarKey)).catch(()=>undefined);
    return this.auth.issueSession(user);
  }
}
