import { IsEmail, IsIn, IsOptional, IsString, MinLength } from 'class-validator';

// DTOs = the exact shape we accept from the client.
// ValidationPipe rejects anything that does not match (server-side validation).
export class RegisterDto {
  @IsString() @MinLength(2) name: string;
  @IsEmail() email: string;
  @IsString() @MinLength(6) password: string;
  // Self-registration can never create an ADMIN - only PATIENT or DOCTOR.
  @IsOptional() @IsIn(['PATIENT', 'DOCTOR']) role?: 'PATIENT' | 'DOCTOR';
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
