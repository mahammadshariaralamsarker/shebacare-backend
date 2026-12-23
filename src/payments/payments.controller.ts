import { Body, Controller, Get, Headers, Post, Req, UseGuards } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { CheckoutDto, VerifyDto } from './dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { Public } from '../auth/public.decorator';
import { CurrentUser } from '../auth/current-user.decorator';

@Controller('api/payments')
export class PaymentsController {
  constructor(private payments: PaymentsService) {}

  // Any logged-in role; the service scopes rows to that role.
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('my') my(@CurrentUser() user: any) {
    return this.payments.my(user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PATIENT')
  @Post('checkout') checkout(@CurrentUser() user: any, @Body() dto: CheckoutDto) {
    return this.payments.checkout(user, dto.appointmentId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('PATIENT', 'ADMIN')
  @Post('verify') verify(@CurrentUser() user: any, @Body() dto: VerifyDto) {
    return this.payments.verify(user, dto.sessionId);
  }

  // No JWT here: Stripe's server calls this. Trust comes from the
  // signature check inside the service, not from a user token.
  @Public()
  @Post('webhook') webhook(@Req() req: any, @Headers('stripe-signature') signature: string) {
    return this.payments.webhook(req.rawBody, signature);
  }
}
