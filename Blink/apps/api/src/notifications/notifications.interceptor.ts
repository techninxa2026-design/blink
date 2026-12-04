import { Injectable, NestInterceptor, ExecutionContext, CallHandler, Logger } from '@nestjs/common';
import { mergeMap } from 'rxjs/operators';
import { NotificationsService } from './notifications.service';
@Injectable()
export class NotificationsInterceptor implements NestInterceptor {
  private readonly logger=new Logger(NotificationsInterceptor.name);
  constructor(private readonly notifications:NotificationsService){}
  intercept(context:ExecutionContext,next:CallHandler){
    if(context.getType()!=='http')return next.handle();
    const req=context.switchToHttp().getRequest();
    if(!req.user?.userId||!['POST','PATCH','PUT','DELETE'].includes(req.method))return next.handle();
    return next.handle().pipe(mergeMap(async result=>{
      try{await this.notifications.capture(req.user.userId,req.method,req.originalUrl||req.url,req.body,result);}
      catch(error){this.logger.error('Notification capture failed',error instanceof Error?error.message:String(error));}
      return result;
    }));
  }
}
