
import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomBytes } from 'node:crypto';
import { GoogleLoginDto } from './dto/google-login.dto';
import { exchangeGoogleCredential } from './google-identity';
import { importGoogleAvatar, removeImportedAvatar } from './google-avatar';
import type { User } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import * as bcrypt from 'bcryptjs';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    const phoneNumber = dto.phoneNumber.trim();
    const name = dto.name.trim();

    const existingUser = await this.prisma.user.findFirst({
      where: {
        OR: [{ email }, { phoneNumber }],
      },
      select: {
        email: true,
        phoneNumber: true,
      },
    });

    if (existingUser) {
      if (existingUser.email === email) {
        throw new ConflictException('Email is already registered');
      }

      throw new ConflictException('Phone number is already registered');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);

    const user = await this.prisma.user.create({
      data: {
        name,
        email,
        phoneNumber,
        passwordHash,
      },
      select: {
        id: true,
        name: true,
        email: true,
        phoneNumber: true,
        avatarKey: true,
        createdAt: true,
      },
    });

    return user;
  }

  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();

    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return this.issueSession(user);
  }

  private async issueSession(user: User) {
    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      email: user.email,
      sv: user.sessionVersion,
    });

    return {
      accessToken,
      refreshToken: await this.jwtService.signAsync({ sub: user.id, sv: user.sessionVersion }, { secret: this.refreshSecret(), expiresIn: '30d', audience: 'blink-session-refresh' }),
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phoneNumber: user.phoneNumber,
        avatarKey: user.avatarKey,
        createdAt: user.createdAt,
      },
    };
  }

  private readonly linkAttempts = new Map<string, { count: number; until: number }>();

  async googleLogin(dto: GoogleLoginDto) {
    const apiKey = this.config.get<string>('FIREBASE_WEB_API_KEY')?.trim();
    if (!apiKey) throw new ServiceUnavailableException('Google sign-in is not configured on the server.');
    const identity = await exchangeGoogleCredential(dto.credential, apiKey);
    const linked = await this.prisma.user.findUnique({ where: { firebaseUid: identity.uid } });
    if (linked) return this.issueSession(linked);

    const existing = await this.prisma.user.findUnique({ where: { email: identity.email } });
    if (existing) {
      if (existing.firebaseUid) throw new ConflictException('This account is already linked to a different Google identity.');
      if (!dto.password) return { requiresPassword: true };
      const now = Date.now();
      for (const [key, attempt] of this.linkAttempts) if (attempt.until <= now) this.linkAttempts.delete(key);
      const attempt = this.linkAttempts.get(existing.id) || { count: 0, until: now + 60000 };
      if (attempt.count >= 5 || this.linkAttempts.size >= 10000) throw new UnauthorizedException('Too many linking attempts. Try again later.');
      attempt.count++;
      this.linkAttempts.set(existing.id, attempt);
      if (!(await bcrypt.compare(dto.password, existing.passwordHash))) throw new UnauthorizedException('Incorrect Blink password.');
      const changed = await this.prisma.user.updateMany({ where: { id: existing.id, firebaseUid: null, passwordHash: existing.passwordHash }, data: { firebaseUid: identity.uid } });
      if (changed.count !== 1) throw new ConflictException('Account changed. Please sign in again.');
      this.linkAttempts.delete(existing.id);
      return this.issueSession(await this.prisma.user.findUniqueOrThrow({ where: { id: existing.id } }));
    }

    if (!dto.phoneNumber || dto.acceptTerms !== true) return { requiresPhone: true };
    if (await this.prisma.user.findUnique({ where: { phoneNumber: dto.phoneNumber } })) throw new ConflictException('Phone number is already registered.');
    const avatarKey = await importGoogleAvatar(identity.picture);
    let user: User;
    try {
      user = await this.prisma.user.create({ data: {
        firebaseUid: identity.uid, email: identity.email, name: identity.name,
        phoneNumber: dto.phoneNumber, passwordHash: await bcrypt.hash(randomBytes(32).toString('hex'), 12),
        avatarKey,
      } });
    } catch (error) {
      if (avatarKey) await removeImportedAvatar(avatarKey);
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('Account already exists. Please sign in again.');
      throw error;
    }
    return this.issueSession(user);
  }

  // Separate signing key and audience: refresh credentials cannot authorize API calls.
  private refreshSecret() {
    return createHmac('sha256', this.config.getOrThrow<string>('JWT_SECRET'))
      .update('blink/session-refresh/v1').digest('hex');
  }

  async refresh(input: unknown) {
    const token = (input as { refreshToken?: unknown } | null)?.refreshToken;
    if (typeof token !== 'string' || token.length > 4096) {
      throw new UnauthorizedException('Sign in again.');
    }
    let claims: { sub: string; sv: number };
    try {
      claims = await this.jwtService.verifyAsync(token, {
        secret: this.refreshSecret(), audience: 'blink-session-refresh',
      });
    } catch {
      throw new UnauthorizedException('Your session has expired. Sign in again.');
    }
    if (!claims.sub || typeof claims.sv !== 'number') throw new UnauthorizedException('Sign in again.');
    const user = await this.prisma.user.findUnique({ where: { id: claims.sub } });
    if (!user || user.sessionVersion !== claims.sv) throw new UnauthorizedException('Your session was revoked.');
    return { accessToken: await this.jwtService.signAsync({
      sub: user.id, email: user.email, sv: user.sessionVersion,
    }) };
  }
}
