import { IsBoolean, IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';

export class CreateDoctorDto {
  @IsString() @MinLength(2) specialty: string;
  @IsString() @MinLength(10) bio: string;
  @IsInt() @Min(0) fee: number;
  @IsInt() @Min(0) experience: number;
  @IsString() @MinLength(2) location: string;
  @IsString() @MinLength(2) availableDays: string;
  // Only used when an ADMIN creates a profile for another user.
  // A doctor creating their own profile cannot set someone else's userId.
  @IsOptional() @IsString() userId?: string;
}

export class UpdateDoctorDto {
  @IsOptional() @IsString() @MinLength(2) specialty?: string;
  @IsOptional() @IsString() @MinLength(10) bio?: string;
  @IsOptional() @IsInt() @Min(0) fee?: number;
  @IsOptional() @IsInt() @Min(0) experience?: number;
  @IsOptional() @IsString() @MinLength(2) location?: string;
  @IsOptional() @IsString() @MinLength(2) availableDays?: string;
  @IsOptional() @IsBoolean() isAvailable?: boolean;
}
