import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class GoogleLoginDto {
  @IsString() @MinLength(20) @MaxLength(10000)
  credential!: string;

  @IsOptional() @IsString() @Matches(/^\+?[0-9]{10,15}$/)
  phoneNumber?: string;

  @IsOptional() @IsString() @MinLength(8) @MaxLength(72)
  password?: string;

  @IsOptional() @IsBoolean()
  acceptTerms?: boolean;
}
