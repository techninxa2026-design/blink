import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class NotificationsService {
  constructor(private readonly db: PrismaService) {}
  async list(userId: string, before?: string) {
    const cursor = before ? await this.db.blinkNotification.findFirst({where:{id:before,userId},select:{id:true}}) : null;
    const [items, unreadCount] = await Promise.all([
      this.db.blinkNotification.findMany({where:{userId},orderBy:[{createdAt:'desc'},{id:'desc'}],take:101,
        ...(cursor ? {cursor:{id:cursor.id},skip:1}: {})}),
      this.db.blinkNotification.count({where:{userId,readAt:null}}),
    ]);
    return {items:items.slice(0,100).map(({dedupeKey: _key,...item})=>item),unreadCount,nextCursor:items.length>100?items[99].id:null};
  }
  async count(userId:string) { return {unreadCount:await this.db.blinkNotification.count({where:{userId,readAt:null}})}; }
  async read(userId:string,id?:string) {
    await this.db.blinkNotification.updateMany({where:{userId,readAt:null,...(id?{id}:{})},data:{readAt:new Date(),dedupeKey:null}});
    return this.count(userId);
  }

  // Called only after an authenticated domain mutation succeeds. No message
  // text, anonymous sender identity, private attachment key or location is copied.
  async capture(actor:string, method:string, path:string, body:any, result:any) {
    const p=path.split('?')[0].split('/').filter(Boolean).map(decodeURIComponent);
    const [area,id,action,sub,extra,last]=p;
    const post=method==='POST', patch=method==='PATCH';
    const db=this.db;
    const emit=async (recipients:(string|null|undefined)[],category:string,title:string,target:string,entityId?:string,secondaryId?:string,detail='Tap to view the update.',groupMessage=false)=>{
      const ids=[...new Set(recipients.filter((x):x is string=>!!x&&x!==actor))];
      if(!ids.length)return;
      // A block prevents a new notification from either side.
      const blocks=await db.userBlock.findMany({where:{OR:[{blockerId:actor,blockedId:{in:ids}},{blockedId:actor,blockerId:{in:ids}}]},select:{blockerId:true,blockedId:true}});
      const denied=new Set(blocks.map(x=>x.blockerId===actor?x.blockedId:x.blockerId));
      const data=ids.filter(x=>!denied.has(x)).map(userId=>({userId,category,title,target,entityId,secondaryId,detail}));
      if(!data.length)return;
      if(groupMessage){
        // A nullable unique key permits one pending notification per sender,
        // recipient and conversation. Reading releases the key for the next burst.
        await db.blinkNotification.createMany({data:data.map(row=>({...row,
          dedupeKey:createHash('sha256').update(JSON.stringify([row.userId,actor,target,entityId,secondaryId])).digest('hex'),
        })),skipDuplicates:true});
      }else await db.blinkNotification.createMany({data});
    };
    const friends=async()=> (await db.friendship.findMany({where:{OR:[{userAId:actor},{userBId:actor}]},select:{userAId:true,userBId:true}})).map(x=>x.userAId===actor?x.userBId:x.userAId);
    const members=async(conversationId:string)=>(await db.conversationMember.findMany({where:{conversationId,muted:false},select:{userId:true}})).map(x=>x.userId);
    if(area==='friends'&&id==='requests'&&post){
      if(!action)await emit([body?.receiverId],'friends','New friend request','friend-requests');
      else if(sub==='accept'||sub==='decline'){
        const req=await db.friendRequest.findUnique({where:{id:action}});
        if(sub==='accept')await emit([req?.senderId],'friends','Your friend request was accepted','friends');
      }
    } else if((area==='moments'||area==='reels')&&post){
      if(id==='upload')await emit(await friends(),area,area==='moments'?'A friend shared a Moment':'A friend shared a Reel',area==='moments'?'moment':'reel',result?.id);
      else if(['react','comments','bp'].includes(action)){
        if(action==='react'&&!result?.myReaction)return;
        const owner=area==='moments'?(await db.moment.findUnique({where:{id},select:{senderId:true}}))?.senderId:(await db.reel.findUnique({where:{id},select:{authorId:true}}))?.authorId;
        let replyAuthor:string|undefined;
        if(action==='comments'&&typeof body?.parentId==='string'){
          replyAuthor=area==='moments'?(await db.momentComment.findUnique({where:{id:body.parentId},select:{authorId:true}}))?.authorId:(await db.reelComment.findUnique({where:{id:body.parentId},select:{authorId:true}}))?.authorId;
        }
        await emit([owner,replyAuthor],area,action==='bp'?'You received Blink Points':action==='comments'?'New comment or reply':'New reaction',area==='moments'?'moment':'reel',id);
      }else if(area==='reels'&&action==='share'){
        const recipients=Array.isArray(body?.friendIds)?body.friendIds.filter((x:unknown):x is string=>typeof x==='string'):[];
        const allowed=await friends();
        await emit(recipients.filter((x:string)=>allowed.includes(x)),'inbox','A friend shared a Reel','reel',id);
      }
    } else if(area==='inbox'){
      if(id==='conversations'&&post&&sub==='read')await db.blinkNotification.updateMany({where:{userId:actor,target:'chat',entityId:action,readAt:null,OR:[{dedupeKey:{not:null}},{title:{in:['New message','New chat attachment','New forwarded message']}}]},data:{readAt:new Date(),dedupeKey:null}});
      if(id==='conversations'&&post&&['messages','media'].includes(sub))await emit(await members(action),'inbox',sub==='media'?'New chat attachment':'New message','chat',action,undefined,'Tap to open the conversation.',true);
      if(id==='messages'&&post&&sub==='reaction'){
        const msg=await db.message.findUnique({where:{id:action},select:{senderId:true,conversationId:true}});
        const reaction=await db.messageReaction.findUnique({where:{messageId_userId:{messageId:action,userId:actor}}});
        if(msg&&reaction)await emit([msg.senderId],'inbox','Someone reacted to your message','chat',msg.conversationId);
      }
      if(id==='messages'&&post&&sub==='forward'&&Array.isArray(body?.friendIds)){
        const sentIds=Array.isArray(result?.messageIds)?result.messageIds.filter((x:unknown):x is string=>typeof x==='string'):[];
        const sent=await db.message.findMany({where:{id:{in:sentIds},senderId:actor},select:{conversationId:true}});
        for(const conversationId of new Set(sent.map(x=>x.conversationId)))await emit(await members(conversationId),'inbox','New forwarded message','chat',conversationId,undefined,'Tap to open the conversation.',true);
      }
      if(id==='groups'&&post&&(!action||sub==='members')){
        const conversationId=action||result?.conversationId||result?.id;
        if(conversationId){const ids=Array.isArray(body?.friendIds)?body.friendIds:[];await emit((await members(conversationId)).filter(x=>ids.includes(x)),'inbox','You were added to a group','chat',conversationId);}
      }
    } else if(area==='checkins'&&(post||patch)){
      await emit(await friends(),'checkins','A friend updated their Check-in','checkins',actor);
    } else if(area==='hearts'&&post){
      const heartId=id||result?.id;
      if(!heartId)return;
      const heart=await db.blinkHeartThread.findUnique({where:{id:heartId}});
      if(!heart)return;
      if(!id||action==='messages')await emit([heart.senderId,heart.receiverId],'hearts','New private Heart message','heart',heartId,undefined,'Tap to open the conversation.',true);
      if(action==='respond'&&heart.status==='ACCEPTED')await emit([heart.senderId],'hearts','Your Heart was accepted','heart',heartId);
      if(action==='reveal')await emit([heart.receiverId],'hearts','A Heart identity was revealed','heart',heartId);
      // Declines and blocks intentionally never notify the anonymous sender.
    } else if(area==='irl'&&id==='plans'){
      if(post&&!action)await emit(await friends(),'irl','A friend created an IRL plan','irl',result?.id);
      else if(action){
        const plan=await db.irlPlan.findUnique({where:{id:action},select:{creatorId:true,invitations:{where:{status:'ACCEPTED'},select:{recipientId:true}}}});
        if(!plan)return;
        const invitees=(await db.irlInterest.findMany({where:{planId:action,userId:{in:plan.invitations.map(x=>x.recipientId)}},select:{userId:true}})).map(x=>x.userId);
        const ownerFriends=await db.friendship.findMany({where:{OR:[{userAId:plan.creatorId,userBId:{in:invitees}},{userBId:plan.creatorId,userAId:{in:invitees}}]},select:{userAId:true,userBId:true}});
        const activeInvitees=ownerFriends.map(x=>x.userAId===plan.creatorId?x.userBId:x.userAId);
        if(post&&sub==='interest')await emit([plan.creatorId],'irl','Someone is interested in your plan','irl',action);
        if(post&&sub==='invitations')await emit([body?.recipientId],'irl','You were invited to a plan','irl-chat',action);
        if(post&&['messages','attachments'].includes(sub))await emit([plan.creatorId,...activeInvitees],'irl','New private plan message','irl-chat',action,undefined,'Tap to open the conversation.',true);
        if(patch&&sub==='location')await emit(activeInvitees,'irl','Meetup location updated','irl',action);
      }
    } else if(area==='Exchange'){
      if(!id&&post&&result?.id)await emit(await friends(),'exchange','A friend published an Exchange post','exchange',result.id);
      if(id&&action==='responses'){
        if(post){const owner=await db.exchangePost.findUnique({where:{id},select:{authorId:true}});await emit([owner?.authorId],'exchange','New Exchange response','exchange',id);}
        if(patch&&last===undefined&&extra==='acknowledge'){const response=await db.exchangeResponse.findUnique({where:{id:sub},select:{authorId:true}});await emit([response?.authorId],'exchange','Your response was acknowledged','exchange',id);}
      }
      if(id&&action==='chats'&&sub&&(post||patch)){
        const thread=await db.exchangeThread.findUnique({where:{id:sub},include:{post:{select:{authorId:true}}}});
        if(thread&&['messages','attachments','offer'].includes(extra)){
          const title=extra==='offer'?'Exchange price offer updated':'New private Exchange message';
          await emit([thread.requesterId,thread.post.authorId],'exchange',title,'exchange-chat',id,sub,'Tap to open the conversation.',extra!=='offer');
        }
      }
      if(id&&action==='chats'&&!sub&&post){const owner=await db.exchangePost.findUnique({where:{id},select:{authorId:true}});await emit([owner?.authorId],'exchange','New Exchange conversation','exchange',id);}
    } else if(area==='secrets'&&post){
      if(!id)await emit(await friends(),'secrets','A new Secret is available','secrets',result?.id);
      else if(['guess','react'].includes(action)){const secret=await db.blinkSecret.findUnique({where:{id},select:{creatorId:true}});await emit([secret?.creatorId],'secrets',action==='guess'?'Someone answered your Secret':'New Secret reaction','secrets',id);}
    } else if(area==='business-match'){
      if(id==='requests'&&post){const req=result?.id?await db.businessConnectionRequest.findUnique({where:{id:result.id}}):null;await emit([req?.receiverId],'business','New business connection request','business');}
      if(id==='requests'&&patch&&action){const req=await db.businessConnectionRequest.findUnique({where:{id:action}});await emit([req?.senderId],'business','Business connection request updated','business');}
      if(id==='chats'&&post&&sub==='messages'){const req=await db.businessConnectionRequest.findUnique({where:{id:action}});await emit([req?.senderId,req?.receiverId],'business','New business message','business-chat',action,undefined,'Tap to open the conversation.',true);}
      if(id==='meetings'&&(post||patch)){const meetingId=action||result?.id;const meeting=meetingId?await db.businessMeeting.findUnique({where:{id:meetingId}}):null;await emit([meeting?.organizerId,meeting?.attendeeId],'meeting','Business meeting updated','meetings');}
    } else if(area==='task-participations'&&post&&action==='submit'){
      const task=await db.creatorTask.findUnique({where:{id},select:{creatorId:true}});await emit([task?.creatorId],'tasks','New task submission','task-reviews',id);
    } else if(area==='creator-tasks'&&post&&!id&&result?.id){
      const task=await db.creatorTask.findUnique({where:{id:result.id},select:{status:true}});
      if(task?.status==='PUBLISHED')await emit(await friends(),'tasks','A new Creator Task is available','task',result.id);
    } else if(area==='creator-tasks'&&post&&action==='submissions'&&p[6]==='review'){
      const participation=await db.taskParticipation.findUnique({where:{id:sub},select:{participantId:true}});
      await emit([participation?.participantId],'tasks',result?.awardedBp>0?'Task reviewed and BP awarded':'Your task answer was reviewed','task',id);
    }
  }
}
