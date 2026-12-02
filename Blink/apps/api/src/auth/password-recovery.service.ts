import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { RequestPasswordRecoveryDto, ResetPasswordDto } from './dto/password-recovery.dto';

const RESPONSE = {
  message: 'If this email is registered, a recovery code will be sent. Check your inbox.',
};
const INVALID = 'Invalid or expired recovery code. Request a new code if needed.';

@Injectable()
export class PasswordRecoveryService {
  private readonly logger = new Logger(PasswordRecoveryService.name);
  constructor(private readonly prisma: PrismaService) {}

  async requestCode(dto: RequestPasswordRecoveryDto) {
    const key = process.env.RESEND_API_KEY?.trim();
    const sender = process.env.BLINK_RESET_FROM_EMAIL?.trim();
    if (!key || !sender) {
      throw new ServiceUnavailableException('Password recovery is temporarily unavailable.');
    }

    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    // A generic response prevents account enumeration.
    if (!user) return RESPONSE;

    const now = new Date();
    const recent = await this.prisma.passwordResetChallenge.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
    });
    if (recent && now.getTime() - recent.createdAt.getTime() < 90_000) {
      return RESPONSE;
    }
    const hourly = await this.prisma.passwordResetChallenge.count({
      where: {
        userId: user.id,
        createdAt: { gte: new Date(now.getTime() - 3_600_000) },
      },
    });
    if (hourly >= 4) return RESPONSE;

    const code = randomInt(0, 100_000_000).toString().padStart(8, '0');
    const challenge = await this.prisma.passwordResetChallenge.create({
      data: {
        userId: user.id,
        codeHash: await bcrypt.hash(code, 12),
        expiresAt: new Date(now.getTime() + 15 * 60_000),
      },
    });

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: AbortSignal.timeout(10_000),
        headers: {
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: sender,
          to: [email],
          subject: 'Your Blink password recovery code',
          text: 'Your Blink recovery code is ' + code +
                '. It expires in 15 minutes. Never share this code. ' +
                'If you did not request it, you can ignore this email.',
        }),
      });
      if (!response.ok) {
        this.logger.error('Password recovery mail provider returned HTTP ' + response.status);
        throw new Error('Recovery email delivery failed');
      }
    } catch {
      await this.prisma.passwordResetChallenge.delete({ where: { id: challenge.id } });
      throw new ServiceUnavailableException('Unable to send recovery email. Please try again.');
    }

    // Invalidate older codes only after delivery is accepted.
    await this.prisma.passwordResetChallenge.updateMany({
      where: { userId: user.id, id: { not: challenge.id }, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    return RESPONSE;
  }

  async resetPassword(dto: ResetPasswordDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.trim().toLowerCase() },
      select: { id: true },
    });
    if (!user) throw new BadRequestException(INVALID);

    const now = new Date();
    const challenge = await this.prisma.passwordResetChallenge.findFirst({
      where: {
        userId: user.id,
        consumedAt: null,
        expiresAt: { gt: now },
        attempts: { lt: 5 },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!challenge) throw new BadRequestException(INVALID);

    // Atomically claim one of five attempts, even under concurrent requests.
    const attempt = await this.prisma.passwordResetChallenge.updateMany({
      where: {
        id: challenge.id,
        consumedAt: null,
        expiresAt: { gt: now },
        attempts: { lt: 5 },
      },
      data: { attempts: { increment: 1 } },
    });
    if (attempt.count !== 1 || !(await bcrypt.compare(dto.code, challenge.codeHash))) {
      throw new BadRequestException(INVALID);
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, 12);
    await this.prisma.$transaction(async (tx) => {
      const claim = await tx.passwordResetChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      if (claim.count !== 1) throw new BadRequestException(INVALID);
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, sessionVersion: { increment: 1 } },
      });
      await tx.passwordResetChallenge.updateMany({
        where: { userId: user.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
    });
    return { message: 'Password updated. Please sign in again.' };
  }
}
