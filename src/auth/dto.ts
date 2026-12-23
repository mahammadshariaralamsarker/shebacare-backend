import { IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

// DTOs = the exact shape we accept from the client.
// ValidationPipe rejects anything that does not match (server-side validation).
export class RegisterDto {
  @IsString() @MinLength(2) @MaxLength(100) name: string;
  @IsEmail() email: string;
  @IsString() @MinLength(6) @MaxLength(100) password: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  // Self-registration can never create an ADMIN - only PATIENT or DOCTOR.
  @IsOptional() @IsIn(['PATIENT', 'DOCTOR']) role?: 'PATIENT' | 'DOCTOR';
}

// Step 1 of OTP registration: same fields as RegisterDto.
export class RequestOtpDto extends RegisterDto {}

export class VerifyOtpDto {
  @IsEmail() email: string;
  @Matches(/^\d{6}$/, { message: 'code must be the 6-digit OTP from your email' }) code: string;
}

export class ResendOtpDto {
  @IsEmail() email: string;
  @IsOptional() @IsIn(['REGISTER', 'RESET']) purpose?: 'REGISTER' | 'RESET';
}

export class ForgotPasswordDto {
  @IsEmail() email: string;
}

export class ResetPasswordDto {
  @IsEmail() email: string;
  @Matches(/^\d{6}$/, { message: 'code must be the 6-digit OTP from your email' }) code: string;
  @IsString() @MinLength(6) @MaxLength(100) newPassword: string;
}

export class LoginDto {
  @IsEmail() email: string;
  @IsString() password: string;
}

export class GoogleDto {
  // Frontend sends the Google ID token (credential) it received from Google.
  @IsOptional() @IsString() idToken?: string;
  @IsOptional() @IsString() credential?: string;
}

export class UpdateProfileDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) name?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
}

export class ChangePasswordDto {
  @IsString() currentPassword: string;
  @IsString() @MinLength(6) @MaxLength(100) newPassword: string;
}
