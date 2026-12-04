import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { Logger } from '@nestjs/common';
import type { Namespace, Socket } from 'socket.io';
import { CallsService } from './calls.service';
import { PrismaService } from '../prisma/prisma.service';

interface CallPayload {
  callId?: unknown;
  calleeId?: unknown;
  kind?: unknown;
  sdp?: unknown;
  candidate?: unknown;
}

interface CallResult {
  ok: boolean;
  callId?: string;
  error?: string;
}

function allowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true; // Android clients do not send a browser Origin.
  const allowed = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:5174',
    'http://127.0.0.1:5174',
    ...(process.env.CORS_ORIGINS ?? '').split(','),
  ].map(value => value.trim().replace(/\/$/, ''));
  return allowed.includes(origin.replace(/\/$/, ''));
}

@WebSocketGateway({
  namespace: '/calls',
  transports: ['websocket'],
  pingInterval: 20000,
  pingTimeout: 15000,
  cors: {
    origin: (origin: string | undefined, cb: (error: Error | null, allow?: boolean) => void) =>
      allowedOrigin(origin)
        ? cb(null, true) : cb(new Error('Origin not allowed')),
    credentials: false,
  },
})
export class CallsGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server!: Namespace;
  private readonly logger = new Logger(CallsGateway.name);
  private readonly online = new Map<string, Set<string>>();
  private readonly ringingTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly calls: CallsService,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  private room(userId: string): string { return `user:${userId}`; }

  // Private invalidation only; all data and reveal rules remain in Hearts REST.
  notifyHeartChange(...userIds: string[]): void {
    for (const id of new Set(userIds)) this.server?.to(this.room(id)).emit('hearts-changed', {});
  }
  private user(client: Socket): string {
    const userId: unknown = client.data.userId;
    if (typeof userId !== 'string' || !userId) throw new Error('Authentication required.');
    return userId;
  }

  // Authenticate during the actual Socket.IO namespace handshake, before
  // the client receives 'connect' or can emit a call-initiate packet.
  afterInit(server: Namespace): void {
    server.use((client, next) => {
      const raw: unknown = client.handshake.auth?.token;
      if (typeof raw !== 'string' || raw.length > 10000) {
        next(new Error('Please sign in again.'));
        return;
      }
      void this.jwt.verifyAsync<{
        sub: string; email: string; exp: number; sv?: number
      }>(raw).then(async payload => {
        if (!payload.sub || !payload.email ||
            !payload.exp || payload.exp * 1000 <= Date.now()) {
          next(new Error('Invalid login session.'));
          return;
        }
        const account = await this.prisma.user.findUnique({
          where: { id: payload.sub },
          select: { email: true, sessionVersion: true },
        });
        if (!account || account.email !== payload.email ||
            account.sessionVersion !== (payload.sv ?? 0)) {
          next(new Error('Login session has been revoked.'));
          return;
        }
        client.data.sessionVersion = account.sessionVersion;
        client.data.userId = payload.sub;
        client.data.expiresAt = payload.exp * 1000;
        next();
      }).catch(() => next(new Error('Please sign in again.')));
    });
  }

  handleConnection(client: Socket): void {
    const userId = this.user(client);
    client.join(this.room(userId));
    const sockets = this.online.get(userId) ?? new Set<string>();
    sockets.add(client.id);
    this.online.set(userId, sockets);

    const remaining = Number(client.data.expiresAt) - Date.now();
    const expiration = setTimeout(() => client.disconnect(true),
      Math.max(0, remaining));
    // Disconnect revoked login sessions even if their call socket is already live.
    const revalidate = setInterval(() => {
      void this.prisma.user.findUnique({
        where: { id: userId },
        select: { sessionVersion: true },
      }).then(account => {
        if (!account || account.sessionVersion !== client.data.sessionVersion) {
          client.disconnect(true);
        }
      }).catch(() => {
        // A transient database outage must not terminate a live call.
      });
    }, 15000);
    client.once('disconnect', () => {
      clearTimeout(expiration);
      clearInterval(revalidate);
    });
  }

  handleDisconnect(client: Socket): void {
    const userId: unknown = client.data.userId;
    if (typeof userId === 'string') {
      const sockets = this.online.get(userId);
      sockets?.delete(client.id);
      if (sockets?.size === 0) this.online.delete(userId);
    }
    for (const call of this.calls.bySocket(client.id)) {
      this.finish(call.id, 'disconnected');
    }
  }

  private fail(error: unknown): CallResult {
    return { ok: false, error: error instanceof Error ? error.message : 'Call unavailable.' };
  }

  private clearRinging(callId: string): void {
    const timeout = this.ringingTimers.get(callId);
    if (timeout) clearTimeout(timeout);
    this.ringingTimers.delete(callId);
  }

  private finish(callId: string, reason: string): void {
    this.clearRinging(callId);
    const call = this.calls.complete(callId);
    if (!call) return;
    // End the live socket session immediately; keep database recording
    // independent so a temporary SQL failure never traps a user on a call.
    void this.calls.persistOutcome(call, reason).catch((error: unknown) => {
      this.logger.error('Could not persist Blink call history', error);
    });
    const event = { callId, reason };
    this.server.to(this.room(call.callerId)).emit('call-ended', event);
    this.server.to(this.room(call.calleeId)).emit('call-ended', event);
  }

  @SubscribeMessage('call-initiate')
  async initiate(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: CallPayload,
  ): Promise<CallResult> {
    try {
      const callerId = this.user(client);
      const calleeId = payload?.calleeId;
      if (typeof calleeId !== 'string' || calleeId.length > 150) {
        return { ok: false, error: 'Invalid recipient.' };
      }
      const call = await this.calls.initiate(callerId, calleeId, client.id, payload.kind);
      if (!this.online.get(calleeId)?.size) {
        this.calls.complete(call.id);
        return { ok: false, error: 'Your friend is not connected. Try again when they are online.' };
      }
      this.server.to(this.room(calleeId)).emit('call-incoming', {
        callId: call.id, callerId, callerName: call.callerName,
        kind: call.kind, startedAt: call.startedAt,
      });
      this.ringingTimers.set(call.id, setTimeout(() => this.finish(call.id, 'missed'), 35000));
      return { ok: true, callId: call.id };
    } catch (error) {
      return this.fail(error);
    }
  }

  @SubscribeMessage('call-accept')
  accept(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: CallPayload,
  ): CallResult {
    try {
      const call = this.calls.accept(payload.callId, this.user(client), client.id);
      this.clearRinging(call.id);
      // Other callee devices clear their incoming invitation.
      this.server.to(this.room(call.calleeId)).emit('call-taken', { callId: call.id });
      this.server.to(call.callerSocketId).emit('call-accepted', { callId: call.id });
      return { ok: true, callId: call.id };
    } catch (error) { return this.fail(error); }
  }

  @SubscribeMessage('call-rejected')
  reject(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: CallPayload,
  ): CallResult {
    try {
      const call = this.calls.find(payload.callId, this.user(client));
      if (call.calleeId !== this.user(client) || call.state !== 'ringing') {
        return { ok: false, error: 'Call no longer ringing.' };
      }
      this.finish(call.id, 'rejected');
      return { ok: true };
    } catch (error) { return this.fail(error); }
  }

  @SubscribeMessage('call-ended')
  end(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: CallPayload,
  ): CallResult {
    try {
      const call = this.calls.find(payload.callId, this.user(client));
      this.finish(call.id, 'ended');
      return { ok: true };
    } catch (error) { return this.fail(error); }
  }

  private forward(
    client: Socket, payload: CallPayload,
    kind: 'call-offer' | 'call-answer' | 'ice-candidate',
  ): CallResult {
    try {
      const callId = payload.callId;
      const peer = this.calls.peerSocket(callId, this.user(client), client.id);
      const contents = kind === 'ice-candidate' ? payload.candidate : payload.sdp;
      const maxSize = kind === 'ice-candidate' ? 8192 : 65536;
      if (contents === null || typeof contents !== 'object' ||
          Array.isArray(contents) || JSON.stringify(contents).length > maxSize) {
        return { ok: false, error: 'Invalid media signal.' };
      }
      if (kind === 'ice-candidate') {
        const candidate = contents as Record<string, unknown>;
        if (typeof candidate.candidate !== 'string') {
          return { ok: false, error: 'Invalid ICE candidate.' };
        }
      } else {
        const description = contents as Record<string, unknown>;
        if (description.type !== (kind === 'call-offer' ? 'offer' : 'answer') ||
            typeof description.sdp !== 'string' || !description.sdp ||
            description.sdp.length > maxSize) {
          return { ok: false, error: 'Invalid SDP description.' };
        }
      }
      this.server.to(peer).emit(kind, { callId, [kind === 'ice-candidate' ? 'candidate' : 'sdp']: contents });
      return { ok: true };
    } catch (error) { return this.fail(error); }
  }

  @SubscribeMessage('call-ice-restart-request')
  requestIceRestart(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: CallPayload,
  ): CallResult {
    try {
      const callId = payload?.callId;
      const peer = this.calls.peerSocket(callId, this.user(client), client.id);
      this.server.to(peer).emit('call-ice-restart-request', { callId });
      return { ok: true };
    } catch (error) { return this.fail(error); }
  }

  @SubscribeMessage('call-offer')
  offer(@ConnectedSocket() client: Socket, @MessageBody() payload: CallPayload): CallResult {
    return this.forward(client, payload, 'call-offer');
  }

  @SubscribeMessage('call-answer')
  answer(@ConnectedSocket() client: Socket, @MessageBody() payload: CallPayload): CallResult {
    return this.forward(client, payload, 'call-answer');
  }

  @SubscribeMessage('ice-candidate')
  ice(@ConnectedSocket() client: Socket, @MessageBody() payload: CallPayload): CallResult {
    return this.forward(client, payload, 'ice-candidate');
  }
}
