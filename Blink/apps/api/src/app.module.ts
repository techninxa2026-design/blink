import { APP_INTERCEPTOR } from '@nestjs/core';
import { NotificationsService } from './notifications/notifications.service';
import { NotificationsController } from './notifications/notifications.controller';
import { NotificationsInterceptor } from './notifications/notifications.interceptor';
import { ExchangeModule } from './exchange/exchange.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { HealthController } from './health.controller';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { MomentsModule } from './moments/moments.module';
import { ProfileModule } from './profile/profile.module';
import { FriendsModule } from './friends/friends.module';
import { InboxModule } from './inbox/inbox.module';
import { CallsModule } from './calls/calls.module';
import { CheckinsModule } from './checkins/checkins.module';
import { IrlModule } from './irl/irl.module';
import { SecretsModule } from './secrets/secrets.module';
import { HeartsModule } from './hearts/hearts.module';
import { BusinessMatchModule } from './business-match/business-match.module';
import { CreatorTasksModule } from './creator-tasks/creator-tasks.module';
import { ReelsModule } from './reels/reels.module';
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuthModule,
    MomentsModule,
    ProfileModule,
    FriendsModule,
    InboxModule,
    CallsModule,
    CheckinsModule,
    IrlModule,
    ExchangeModule,
    SecretsModule,
    HeartsModule,
    BusinessMatchModule,
    CreatorTasksModule,
    ReelsModule,
  ],
  controllers: [AppController, HealthController, NotificationsController],
  providers: [AppService, NotificationsService, {provide:APP_INTERCEPTOR,useClass:NotificationsInterceptor}],
})
export class AppModule {}
