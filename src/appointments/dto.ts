import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateAppointmentDto {
  @IsString() doctorId: string; // DoctorProfile id
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' }) date: string;
  @IsString() @MinLength(3) timeSlot: string; // e.g. "10:00 AM"
  @IsString() @MinLength(3) @MaxLength(500) reason: string; // reason / symptoms
  // Patient details collected at booking time.
  @IsString() @MinLength(2) @MaxLength(100) patientName: string;
  @Matches(/^[+0-9][0-9\s-]{6,19}$/, { message: 'phone must be a valid contact number' }) phone: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(120) age?: number;
  @IsOptional() @IsIn(['Male', 'Female', 'Other']) gender?: string;
  @IsOptional() @IsString() @MaxLength(200) reference?: string; // how heard / referred by
  @IsOptional() @IsString() @MaxLength(300) address?: string; // address / area
  @IsOptional() @IsString() @MaxLength(30) promoCode?: string; // offer code, e.g. SHEBA20
}

export class UpdateStatusDto {
  @IsIn(['PENDING', 'PAID', 'APPROVED', 'COMPLETED', 'CANCELLED']) status: string;
}

export class DoctorNoteDto {
  @IsString() @MaxLength(2000) note: string;
}
export class FollowupDto {
  @IsIn(['upcoming', 'unpaid', 'completed']) kind: string;
}
