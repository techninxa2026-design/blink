import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';

export interface AuthenticatedUser {
  userId: string;
  email: string;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwtService: JwtService, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      headers: { authorization?: string };
      user?: AuthenticatedUser;
    }>();

    const authorization = request.headers.authorization;
    const [scheme, token] = authorization?.split(' ') ?? [];

    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Please log in to continue.');
    }

    try {
      const payload = await this.jwtService.verifyAsync<{
        sub: string;
        email: string;
        sv?: number;
      }>(token);

      if (!payload.sub || !payload.email) {
        throw new UnauthorizedException('Invalid login token.');
      }

      // A password recovery immediately invalidates every older JWT.
      // Legacy tokens with no version are treated as version zero until expiry.
      const account = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: { email: true, sessionVersion: true },
      });
      if (!account || account.email !== payload.email ||
          account.sessionVersion !== (payload.sv ?? 0)) {
        throw new UnauthorizedException('Your session has been revoked. Sign in again.');
      }

      request.user = {
        userId: payload.sub,
        email: payload.email,
      };

      return true;
    } catch {
      throw new UnauthorizedException(
        'Your login session is invalid or has expired. Please log in again.',
      );
    }
  }
}