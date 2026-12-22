import { IsBoolean, IsIn } from 'class-validator';

export class UpdateRoleDto { @IsIn(['PATIENT', 'DOCTOR', 'ADMIN']) role: string; }
export class UpdateBlockDto { @IsBoolean() isBlocked: boolean; }
