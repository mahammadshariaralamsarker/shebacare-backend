import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class SendFollowupsDto {
  // Which follow-up list to email; default = tomorrow's reminders.
  @IsOptional() @IsIn(['upcoming', 'unpaid', 'completed', 'all']) kind?: string;
}

export class UpdateRoleDto { @IsIn(['PATIENT', 'DOCTOR', 'ADMIN']) role: string; }
export class UpdateBlockDto { @IsBoolean() isBlocked: boolean; }

export class UpdateRefundDto {
  @IsIn(['NONE', 'REQUESTED', 'REFUNDED']) refundStatus: string;
}

export class CreateOfferDto {
  @IsString() @MinLength(2) @MaxLength(120) title: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @Matches(/^[A-Za-z0-9_-]{3,30}$/, { message: 'code must be 3-30 letters, numbers, - or _' }) code: string;
  // Capped at 90 so a discounted Stripe checkout always has a real amount.
  @IsInt() @Min(1) @Max(90) discountPercent: number;
  @IsOptional() @IsDateString() expiresAt?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateOfferDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) title?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @Matches(/^[A-Za-z0-9_-]{3,30}$/, { message: 'code must be 3-30 letters, numbers, - or _' }) code?: string;
  @IsOptional() @IsInt() @Min(1) @Max(90) discountPercent?: number;
  @IsOptional() @IsDateString() expiresAt?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CreateNoticeDto {
  @IsString() @MinLength(2) @MaxLength(150) title: string;
  @IsString() @MinLength(2) @MaxLength(2000) body: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateNoticeDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(150) title?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(2000) body?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateDoctorFlagsDto {
  @IsOptional() @IsBoolean() isFeatured?: boolean;
  @IsOptional() @IsBoolean() isApproved?: boolean;
}
