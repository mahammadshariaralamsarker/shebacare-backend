import { Body, Controller, Get, Patch, Post, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import {
  ForgotPasswordDto, GoogleDto, LoginDto, RegisterDto, RequestOtpDto,
  ResendOtpDto, ResetPasswordDto, VerifyOtpDto, UpdateProfileDto, ChangePasswordDto,
} from './dto';
import { JwtAuthGuard } from './jwt-auth.guard';
import { CurrentUser } from './current-user.decorator';
import { Public } from './public.decorator';
import { RateLimitGuard } from './rate-limit.guard';

@Controller('api/auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  // OTP-verified registration: request code -> verify code -> account + JWT.
  @Public()
  @UseGuards(RateLimitGuard)
  @Post('register/request-otp') requestOtp(@Body() dto: RequestOtpDto) {
    return this.auth.requestRegisterOtp(dto);
  }
  @Public()
  @UseGuards(RateLimitGuard)
  @Post('register/verify-otp') verifyOtp(@Body() dto: VerifyOtpDto) {
    return this.auth.verifyRegisterOtp(dto);
  }
  @Public()
  @UseGuards(RateLimitGuard)
  @Post('register/resend-otp') resendOtp(@Body() dto: ResendOtpDto) {
    return this.auth.resendOtp(dto);
  }
  // Deprecated: starts the OTP flow instead of creating an account directly.
  @Public()
  @UseGuards(RateLimitGuard)
  @Post('register') register(@Body() dto: RegisterDto) { return this.auth.register(dto); }

  @Public()
  @UseGuards(RateLimitGuard)
  @Post('forgot-password') forgot(@Body() dto: ForgotPasswordDto) {
    return this.auth.forgotPassword(dto);
  }
  @Public()
  @UseGuards(RateLimitGuard)
  @Post('reset-password') reset(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto);
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @Post('login') login(@Body() dto: LoginDto) { return this.auth.login(dto); }
  @Public()
  @UseGuards(RateLimitGuard)
  @Post('google') google(@Body() dto: GoogleDto) { return this.auth.google(dto); }

  @UseGuards(JwtAuthGuard)
  @Get('me') me(@CurrentUser() user: any) { return this.auth.me(user.id); }

  // Website account area (patient profile / password), all roles allowed.
  @UseGuards(JwtAuthGuard)
  @Patch('profile') updateProfile(@CurrentUser() user: any, @Body() dto: UpdateProfileDto) {
    return this.auth.updateProfile(user.id, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Post('change-password') changePassword(@CurrentUser() user: any, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(user.id, dto);
  }
}
