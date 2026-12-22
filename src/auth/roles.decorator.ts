import { SetMetadata } from '@nestjs/common';

// Usage: @Roles('ADMIN') above a route. RolesGuard reads this metadata.
export const ROLES_KEY = 'roles';
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
