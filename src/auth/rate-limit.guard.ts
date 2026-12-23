import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
// Simple in-memory rate limit for auth/OTP endpoints: 10 req / 10 min / IP+path.
const hits = new Map<string, number[]>();
@Injectable()
export class RateLimitGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const key = `${req.ip || req.socket?.remoteAddress || 'unknown'}:${req.path}`;
    const now = Date.now(), windowMs = 10 * 60 * 1000, limit = 10;
    const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (list.length >= limit) throw new HttpException('Too many attempts, try again later', HttpStatus.TOO_MANY_REQUESTS);
    list.push(now); hits.set(key, list);
    return true;
  }
}
