import { Controller, Get, Patch, Param, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { NotificationsService } from './notifications.service';
type Auth = {user:{userId:string}};
@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly notifications:NotificationsService){}
  @Get() list(@Req() req:Auth,@Query('before') before?:string){return this.notifications.list(req.user.userId,before);}
  @Get('unread') unread(@Req() req:Auth){return this.notifications.count(req.user.userId);}
  @Patch('read-all') readAll(@Req() req:Auth){return this.notifications.read(req.user.userId);}
  @Patch(':id/read') read(@Req() req:Auth,@Param('id') id:string){return this.notifications.read(req.user.userId,id);}
}
