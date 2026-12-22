import { IsString } from 'class-validator';

export class CheckoutDto { @IsString() appointmentId: string; }
export class VerifyDto { @IsString() sessionId: string; }
