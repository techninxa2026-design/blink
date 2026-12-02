import { jest } from '@jest/globals';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import type { PrismaService } from '../prisma/prisma.service';
import { PasswordRecoveryService } from './password-recovery.service';

describe('Password recovery safety', () => {
  it('never confirms whether an email is registered', async () => {
    const svc = new PasswordRecoveryService({
      user: { findUnique: jest.fn(async () => null) },
    } as unknown as PrismaService);
    const key = process.env.RESEND_API_KEY;
    const sender = process.env.BLINK_RESET_FROM_EMAIL;
    process.env.RESEND_API_KEY = 'test-key';
    process.env.BLINK_RESET_FROM_EMAIL = 'Blink <noreply@example.com>';
    try {
      await expect(svc.requestCode({ email: 'missing@example.com' }))
        .resolves.toMatchObject({ message: expect.stringContaining('If this email') });
    } finally {
      if (key === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = key;
      if (sender === undefined) delete process.env.BLINK_RESET_FROM_EMAIL;
      else process.env.BLINK_RESET_FROM_EMAIL = sender;
    }
  });

  it('does not issue codes without an email delivery provider', async () => {
    const oldKey = process.env.RESEND_API_KEY;
    delete process.env.RESEND_API_KEY;
    try {
      await expect(new PasswordRecoveryService({} as PrismaService)
        .requestCode({email:'test@example.com'}))
        .rejects.toThrow(ServiceUnavailableException);
    } finally {
      if (oldKey) process.env.RESEND_API_KEY = oldKey;
    }
  });

  it('rejects incorrect recovery codes without updating a password', async () => {
    const hash = await bcrypt.hash('12345678', 4);
    const update = jest.fn(async () => ({ count: 1 }));
    const prisma = {
      user: { findUnique: jest.fn(async () => ({ id: 'u1' })) },
      passwordResetChallenge: {
        findFirst: jest.fn(async () => ({
          id: 'challenge', userId: 'u1', codeHash: hash,
        })),
        updateMany: update,
      },
    };
    const svc = new PasswordRecoveryService(prisma as unknown as PrismaService);
    await expect(svc.resetPassword({
      email: 'test@example.com', code: '87654321', newPassword: 'newSecurePassword',
    })).rejects.toThrow(BadRequestException);
    expect(update).toHaveBeenCalledTimes(1);
  });
});
