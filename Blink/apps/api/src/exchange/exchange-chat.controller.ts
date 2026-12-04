import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
  UploadedFile,
  UseInterceptors,
  Res,
  StreamableFile,
} from '@nestjs/common';

import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ExchangeChatService } from './exchange-chat.service';

type AuthenticatedRequest = {
  user: {
    userId: string;
  };
};

@Controller('Exchange/:postId/chats')
@UseGuards(JwtAuthGuard)
export class ExchangeChatController {
  constructor(
    private readonly chat: ExchangeChatService,
  ) {}

  @Get('mine')
  myThread(
    @Req() req: AuthenticatedRequest,
    @Param('postId') postId: string,
  ) {
    return this.chat.myThread(
      req.user.userId,
      postId,
    );
  }

  @Post()
  start(
    @Req() req: AuthenticatedRequest,
    @Param('postId') postId: string,
  ) {
    return this.chat.startThread(
      req.user.userId,
      postId,
    );
  }

  @Get()
  interestedPeople(
    @Req() req: AuthenticatedRequest,
    @Param('postId') postId: string,
  ) {
    return this.chat.ownerThreads(
      req.user.userId,
      postId,
    );
  }

  @Get(':threadId/messages')
  messages(
    @Req() req: AuthenticatedRequest,
    @Param('postId') postId: string,
    @Param('threadId') threadId: string,
  ) {
    return this.chat.messages(
      req.user.userId,
      postId,
      threadId,
    );
  }

  @Post(':threadId/messages')
  send(
    @Req() req: AuthenticatedRequest,
    @Param('postId') postId: string,
    @Param('threadId') threadId: string,
    @Body() body: { text?: string },
  ) {
    return this.chat.sendMessage(
      req.user.userId,
      postId,
      threadId,
      body?.text,
    );
  }

  @Post(':threadId/attachments')
  @UseInterceptors(FileInterceptor('file', {
    storage: memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 2 },
  }))
  sendAttachment(@Req() req: AuthenticatedRequest, @Param('postId') postId: string,
    @Param('threadId') threadId: string, @UploadedFile() file: Express.Multer.File,
    @Body() body: { text?: string }) {
    return this.chat.sendAttachment(req.user.userId, postId, threadId, file, body?.text);
  }

  @Get(':threadId/attachments/:messageId')
  async attachment(@Req() req: AuthenticatedRequest, @Param('postId') postId: string,
    @Param('threadId') threadId: string, @Param('messageId') messageId: string,
    @Res({ passthrough: true }) res: Response) {
    const result = await this.chat.getAttachment(req.user.userId, postId, threadId, messageId);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const encoded = encodeURIComponent(result.name).replace(/['()*]/g, ch => '%' + ch.charCodeAt(0).toString(16));
    return new StreamableFile(result.stream, { type: result.mime, length: result.size,
      disposition: (result.mime.startsWith('image/') ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encoded });
  }
}