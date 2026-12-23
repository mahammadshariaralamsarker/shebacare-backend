import { SetMetadata } from '@nestjs/common';
export const IS_PUBLIC_KEY = 'isPublic';
// Mark a route public; everything else requires JWT (global guard).
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
