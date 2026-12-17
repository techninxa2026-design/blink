
import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import type { User } from '@prisma/client';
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

  async issueSession(user: User) {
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
