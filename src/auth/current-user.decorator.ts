import { createParamDecorator, ExecutionContext } from '@nestjs/common';

// Usage: handler(@CurrentUser() user) - JwtAuthGuard put the user on req.user.
export const CurrentUser = createParamDecorator((_data, ctx: ExecutionContext) => {
  return ctx.switchToHttp().getRequest().user;
});
