import { Controller, Get, Header, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from './prisma/prisma.service';

@Controller('health')
@Header('Cache-Control', 'no-store')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('live')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready() {
    try {
      // Check connectivity AND the additive password-recovery schema.
      await this.prisma.$queryRaw`SELECT 1`;
      await this.prisma.user.findFirst({ select: { sessionVersion: true } });
      await this.prisma.passwordResetChallenge.findFirst({ select: { id: true } });
      return { status: 'ready' };
    } catch {
      throw new ServiceUnavailableException('Database is not ready');
    }
  }
}
