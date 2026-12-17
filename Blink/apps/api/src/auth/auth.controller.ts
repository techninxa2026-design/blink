
import {
  Body,
  Get,
  Header,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { GoogleAuthService } from './google-auth.service';
import { GoogleSignInDto } from './dto/google-sign-in.dto';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { RequestPasswordRecoveryDto, ResetPasswordDto } from './dto/password-recovery.dto';
import { PasswordRecoveryService } from './password-recovery.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService, private readonly recovery: PasswordRecoveryService, private readonly google: GoogleAuthService) {}

  @Get('google/config')
  @Header('Cache-Control', 'no-store')
  googleConfig() { return { clientId: this.google.clientId() || null }; }

  @Post('google')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  googleSignIn(@Body() dto: GoogleSignInDto) { return this.google.signIn(dto); }

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(@Body() dto: RegisterDto) {
    const user = await this.authService.register(dto);

    return {
      message: 'Registration successful',
      user,
    };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(@Body() input: unknown) {
    return this.authService.refresh(input);
  }

  @Post('password/request')
  @HttpCode(HttpStatus.OK)
  requestPasswordRecovery(@Body() dto: RequestPasswordRecoveryDto) {
    return this.recovery.requestCode(dto);
  }

  @Post('password/reset')
  @HttpCode(HttpStatus.OK)
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.recovery.resetPassword(dto);
  }
}
