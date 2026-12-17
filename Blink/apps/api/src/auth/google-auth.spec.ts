import { jest } from '@jest/globals';
import { generateKeyPairSync } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UnauthorizedException, ServiceUnavailableException } from '@nestjs/common';
import { GoogleTokenVerifier } from './google-token';
import { GoogleAuthService } from './google-auth.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuthService } from './auth.service';
import * as bcrypt from 'bcryptjs';

const clientId = 'test.apps.googleusercontent.com';
const keypair = generateKeyPairSync('rsa', {modulusLength:2048});
const jwt = new JwtService({secret:'blink-test-secret'});
const publicKey = {...keypair.publicKey.export({format:'jwk'}),kid:'test-key',alg:'RS256',use:'sig'};
function credential(overrides: Record<string,unknown> = {}) {
  return jwt.sign({sub:'123456789',email:'test@gmail.com',email_verified:true,name:'Test User',
    ...overrides}, {privateKey:keypair.privateKey.export({type:'pkcs8',format:'pem'}).toString(),
    algorithm:'RS256',keyid:'test-key',audience:clientId,issuer:'https://accounts.google.com',expiresIn:'5m'});
}
function mockKeys() {
  return jest.spyOn(globalThis,'fetch').mockImplementation(async ()=>new Response(JSON.stringify({keys:[publicKey]}),
    {headers:{'cache-control':'max-age=3600','content-type':'application/json'}}));
}
afterEach(()=>jest.restoreAllMocks());
describe('Google ID token verification',()=>{
  it('accepts a signed identity, caches keys, rejects a different audience',async()=>{
    const fetchMock=mockKeys();const verifier=new GoogleTokenVerifier(jwt);
    await expect(verifier.verify(credential(),clientId)).resolves.toMatchObject({subject:'123456789',email:'test@gmail.com',authoritative:true});
    await expect(verifier.verify(credential(),'other-client')).rejects.toThrow(UnauthorizedException);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('rejects tampering, unverified email and Blink HS256 tokens',async()=>{
    mockKeys();const verifier=new GoogleTokenVerifier(jwt);
    const [head,body,sig]=credential().split('.');
    const changed=Buffer.from(JSON.stringify({...JSON.parse(Buffer.from(body,'base64url').toString()),email:'victim@gmail.com'})).toString('base64url');
    await expect(verifier.verify([head,changed,sig].join('.'),clientId)).rejects.toThrow(UnauthorizedException);
    await expect(verifier.verify(credential({email_verified:false}),clientId)).rejects.toThrow(UnauthorizedException);
    await expect(verifier.verify(jwt.sign({sub:'123456789'}),clientId)).rejects.toThrow(UnauthorizedException);
  });
  it('rejects arbitrary avatar URLs and marks external email non-authoritative',async()=>{
    mockKeys();
    await expect(new GoogleTokenVerifier(jwt).verify(credential({email:'test@example.com',picture:'http://127.0.0.1/private'}),clientId))
      .resolves.toMatchObject({picture:null,authoritative:false});
  });
});
describe('Google account association',()=>{
  const issueSession=jest.fn(async()=>({accessToken:'blink-session'}));
  function setup(existing:unknown=null, linked:unknown=null, enabled=true) {
    const prisma={googleIdentity:{findUnique:jest.fn(async()=>linked)},user:{findUnique:jest.fn(async()=>existing)},$transaction:jest.fn()};
    return {prisma,service:new GoogleAuthService(prisma as unknown as PrismaService,{issueSession} as unknown as AuthService,new ConfigService(enabled?{GOOGLE_WEB_CLIENT_ID:clientId}:{}),jwt)};
  }
  it('is disabled without configuration',async()=>{
    await expect(setup(null,null,false).service.signIn({credential:credential()})).rejects.toThrow(ServiceUnavailableException);
  });
  it('requires phone for new account and password proof for existing account',async()=>{
    mockKeys();
    const fresh=setup();
    await expect(fresh.service.signIn({credential:credential()})).resolves.toMatchObject({next:'phone'});
    const existing=setup({id:'existing',passwordHash:await bcrypt.hash('correct-password',4)});
    await expect(existing.service.signIn({credential:credential()})).resolves.toMatchObject({next:'link'});
    await expect(existing.service.signIn({credential:credential(),password:'incorrect-password'})).rejects.toThrow(UnauthorizedException);
    expect(existing.prisma.$transaction).not.toHaveBeenCalled();
  });
  it('uses the stable subject for a returning user',async()=>{
    mockKeys();const linked=setup(null,{user:{id:'original'}});
    await expect(linked.service.signIn({credential:credential()})).resolves.toMatchObject({accessToken:'blink-session'});
    expect(linked.prisma.user.findUnique).not.toHaveBeenCalled();
  });
  it('does not create accounts based on a third-party email assertion',async()=>{
    mockKeys();const fresh=setup();
    await expect(fresh.service.signIn({credential:credential({email:'test@example.com'}),phoneNumber:'+8801700000009'})).rejects.toThrow(UnauthorizedException);
    expect(fresh.prisma.$transaction).not.toHaveBeenCalled();
  });
});
