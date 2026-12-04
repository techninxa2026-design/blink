import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ExchangeChatService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  private async getPost(postId: string) {
    const post = await this.prisma.exchangePost.findUnique({
      where: { id: postId },
      select: {
        id: true,
        authorId: true,
        status: true,
      },
    });

    if (!post) {
      throw new NotFoundException('Exchange post not found.');
    }

    return post;
  }

  private async ensureNotBlocked(
    ownerId: string,
    requesterId: string,
  ) {
    const blocked = await this.prisma.userBlock.findFirst({
      where: {
        OR: [
          {
            blockerId: ownerId,
            blockedId: requesterId,
          },
          {
            blockerId: requesterId,
            blockedId: ownerId,
          },
        ],
      },
    });

    if (blocked) {
      throw new ForbiddenException(
        'Private conversation is unavailable.',
      );
    }
  }

  private async getAuthorizedThread(
    userId: string,
    postId: string,
    threadId: string,
  ) {
    const thread = await this.prisma.exchangeThread.findFirst({
      where: {
        id: threadId,
        postId,
      },
      include: {
        post: {
          select: { authorId: true },
        },
      },
    });

    if (!thread) {
      throw new NotFoundException(
        'Conversation not found.',
      );
    }

    if (
      userId !== thread.post.authorId &&
      userId !== thread.requesterId
    ) {
      throw new ForbiddenException(
        'You cannot access this conversation.',
      );
    }

    await this.ensureNotBlocked(
      thread.post.authorId,
      thread.requesterId,
    );

    return thread;
  }

  // Return an existing conversation for an interested user.
  async myThread(userId: string, postId: string) {
    const post = await this.getPost(postId);

    if (post.authorId === userId) {
      throw new BadRequestException(
        'The post owner must select a conversation.',
      );
    }

    await this.ensureNotBlocked(post.authorId, userId);

    const thread = await this.prisma.exchangeThread.findUnique({
      where: {
        postId_requesterId: {
          postId,
          requesterId: userId,
        },
      },
      select: { id: true },
    });

    return {
      threadId: thread?.id ?? null,
    };
  }

  // Create or reuse one conversation per interested user.
  async startThread(userId: string, postId: string) {
    const post = await this.getPost(postId);

    if (post.authorId === userId) {
      throw new BadRequestException(
        'You cannot request your own service.',
      );
    }

    await this.ensureNotBlocked(post.authorId, userId);

    const existing = await this.prisma.exchangeThread.findUnique({
      where: {
        postId_requesterId: {
          postId,
          requesterId: userId,
        },
      },
      select: { id: true },
    });

    if (existing) {
      return { threadId: existing.id };
    }

    if (post.status === 'CLOSED') {
      throw new BadRequestException(
        'This Exchange is closed to new conversations.',
      );
    }

    const thread = await this.prisma.exchangeThread.upsert({
      where: {
        postId_requesterId: {
          postId,
          requesterId: userId,
        },
      },
      create: {
        postId,
        requesterId: userId,
      },
      update: {},
      select: { id: true },
    });

    return { threadId: thread.id };
  }

  // Only the post owner sees all interested people.
  async ownerThreads(userId: string, postId: string) {
    const post = await this.getPost(postId);

    if (post.authorId !== userId) {
      throw new ForbiddenException(
        'Only the post owner can see interested users.',
      );
    }

    return this.prisma.exchangeThread.findMany({
      where: { postId },
      include: {
        requester: {
          select: {
            id: true,
            name: true,
            avatarKey: true,
          },
        },
        _count: {
          select: {
            messages: true,
          },
        },
      },
      orderBy: {
        updatedAt: 'desc',
      },
    });
  }

  // Only the two participants can read messages.
  async messages(
    userId: string,
    postId: string,
    threadId: string,
  ) {
    await this.getAuthorizedThread(
      userId,
      postId,
      threadId,
    );

    const messages = await this.prisma.exchangeChatMessage.findMany({
      where: { threadId },
      select: {
        id: true,
        text: true,
        attachmentName: true,
        attachmentMime: true,
        attachmentSize: true,
        senderId: true,
        createdAt: true,
        sender: {
          select: {
            id: true,
            name: true,
            avatarKey: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
      take: 100,
    });

    return messages.reverse();
  }

  // Send a private message.
  async sendMessage(
    userId: string,
    postId: string,
    threadId: string,
    value: unknown,
    attachment?: { attachmentKey: string; attachmentName: string; attachmentMime: string; attachmentSize: number },
  ) {
    await this.getAuthorizedThread(
      userId,
      postId,
      threadId,
    );

    const text =
      typeof value === 'string'
        ? value.trim()
        : '';

    if ((!attachment && text.length < 1) || text.length > 2000) {
      throw new BadRequestException(
        'Message must be between 1 and 2000 characters.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const message = await tx.exchangeChatMessage.create({
        data: {
          threadId,
          senderId: userId,
          text,
          ...attachment,
        },
        include: {
          sender: {
            select: {
              id: true,
              name: true,
            avatarKey: true,
            },
          },
        },
      });

      await tx.exchangeThread.update({
        where: { id: threadId },
        data: {
          updatedAt: new Date(),
        },
      });

      return message;
    });
  }

  private attachmentDirectory() {
    return join(process.cwd(), 'inbox-storage', 'exchange-private');
  }

  async sendAttachment(userId: string, postId: string, threadId: string,
    file: Express.Multer.File | undefined, caption: unknown) {
    await this.getAuthorizedThread(userId, postId, threadId);
    if (!file?.buffer?.length || file.size > 10 * 1024 * 1024) {
      throw new BadRequestException('Choose a file up to 10 MB.');
    }
    const data = file.buffer;
    const hex = data.subarray(0, 12).toString('hex');
    // Do not trust a client-supplied MIME. Only known raster formats render inline.
    const mime = hex.startsWith('ffd8ff') ? 'image/jpeg'
      : hex.startsWith('89504e470d0a1a0a') ? 'image/png'
      : (data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP') ? 'image/webp'
      : hex.startsWith('474946383761') || hex.startsWith('474946383961') ? 'image/gif'
      : 'application/octet-stream';
    const name = (file.originalname || 'Attachment').replace(/[\\/\x00-\x1f\x7f]/g, '_').slice(0, 240) || 'Attachment';
    const key = randomUUID();
    const dir = this.attachmentDirectory();
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const path = join(dir, key);
    await writeFile(path, data, { flag: 'wx', mode: 0o600 });
    try {
      return await this.sendMessage(userId, postId, threadId, caption, {
        attachmentKey: key, attachmentName: name, attachmentMime: mime, attachmentSize: file.size,
      });
    } catch (error) {
      await unlink(path).catch(() => {});
      throw error;
    }
  }

  async getAttachment(userId: string, postId: string, threadId: string, messageId: string) {
    await this.getAuthorizedThread(userId, postId, threadId);
    const item = await this.prisma.exchangeChatMessage.findFirst({
      where: { id: messageId, threadId },
      select: { attachmentKey: true, attachmentName: true, attachmentMime: true, attachmentSize: true },
    });
    if (!item?.attachmentKey || !/^[a-f0-9-]{36}$/.test(item.attachmentKey)) {
      throw new NotFoundException('Attachment not found.');
    }
    const path = join(this.attachmentDirectory(), item.attachmentKey);
    const info = await stat(path).catch(() => null);
    if (!info?.isFile()) throw new NotFoundException('Attachment unavailable.');
    return { stream: createReadStream(path), name: item.attachmentName || 'Attachment',
      mime: item.attachmentMime || 'application/octet-stream', size: info.size };
  }
}