import { IsIn, IsString, Matches, MinLength } from 'class-validator';

export class CreateAppointmentDto {
  @IsString() doctorId: string; // DoctorProfile id
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' }) date: string;
  @IsString() @MinLength(3) timeSlot: string; // e.g. "10:00 AM"
  @IsString() @MinLength(3) reason: string;
}

export class UpdateStatusDto {
  @IsIn(['PENDING', 'PAID', 'APPROVED', 'COMPLETED', 'CANCELLED']) status: string;
}
