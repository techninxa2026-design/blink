import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards, UploadedFile, UseInterceptors, Res, StreamableFile } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { IrlService } from './irl.service';
type AuthRequest = { user: { userId: string } };
@Controller('irl')
@UseGuards(JwtAuthGuard)
export class IrlController {
  constructor(private readonly service: IrlService) {}
  @Get('invitations') invitations(@Req() req: AuthRequest) { return this.service.invitations(req.user.userId); }
  @Post('plans/:id/invitations') invite(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: { recipientId?: string }) { return this.service.invite(req.user.userId, id, body?.recipientId || ''); }
  @Delete('plans/:id/participants/:participantId') removeParticipant(@Req() req: AuthRequest, @Param('id') id: string, @Param('participantId') participantId: string) { return this.service.removeParticipant(req.user.userId, id, participantId); }
  @Patch('plans/:id/location') updateLocation(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) { return this.service.updateMeetupLocation(req.user.userId, id, body); }
  @Get('plans/:id/messages') inboxMessages(@Req() req: AuthRequest, @Param('id') id: string) { return this.service.inboxMessages(req.user.userId, id); }
  @Post('plans/:id/messages') sendInboxMessage(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) { return this.service.sendInboxMessage(req.user.userId, id, body); }
  @Get('plans') plans(@Req() req: AuthRequest) { return this.service.list(req.user.userId); }
  @Post('plans') create(@Req() req: AuthRequest, @Body() body: unknown) { return this.service.create(req.user.userId, body); }
  @Delete('plans/:id') remove(@Req() req: AuthRequest, @Param('id') id: string) { return this.service.remove(req.user.userId, id); }
  @Post('plans/:id/interest') interest(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) { return this.service.interest(req.user.userId, id, body); }
  @Delete('plans/:id/interest') withdraw(@Req() req: AuthRequest, @Param('id') id: string) { return this.service.withdraw(req.user.userId, id); }

  @Post('plans/:id/attachments')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 2 } }))
  sendAttachment(@Req() req: AuthRequest, @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File, @Body() body: { text?: string }) {
    return this.service.sendAttachment(req.user.userId, id, file, body?.text);
  }

  @Get('plans/:id/attachments/:messageId')
  async attachment(@Req() req: AuthRequest, @Param('id') id: string,
    @Param('messageId') messageId: string, @Res({ passthrough: true }) res: Response) {
    const result = await this.service.getAttachment(req.user.userId, id, messageId);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const name = encodeURIComponent(result.name).replace(/['()*]/g, ch => '%' + ch.charCodeAt(0).toString(16));
    return new StreamableFile(result.stream, { type: result.mime, length: result.size,
      disposition: (result.mime.startsWith('image/') ? 'inline' : 'attachment') + "; filename*=UTF-8''" + name });
  }
}
