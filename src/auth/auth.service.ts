import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import * as jwt from 'jsonwebtoken';
import { randomInt } from 'crypto';
import { OAuth2Client } from 'google-auth-library';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { ForgotPasswordDto, GoogleDto, LoginDto, RegisterDto, RequestOtpDto, ResendOtpDto, ResetPasswordDto, VerifyOtpDto, UpdateProfileDto, ChangePasswordDto } from './dto';

const OTP_TTL_MS = 10 * 60 * 1000; // code valid 10 minutes
const RESEND_GAP_MS = 60 * 1000; // one OTP mail per minute per email+purpose
const MAX_ATTEMPTS = 5;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  constructor(private prisma: PrismaService, private mail: MailService) {}

  // Never send passwordHash / googleId to the client.
  private publicUser(user: any) {
    return {
      id: user.id, name: user.name, email: user.email, phone: user.phone ?? null,
      role: user.role, emailVerified: !!user.emailVerified,
      isBlocked: user.isBlocked, createdAt: user.createdAt,
    };
  }

  private signToken(user: any) {
    // Token carries only identity + role; secret stays in env, never in code.
    return jwt.sign(
      { sub: user.id, email: user.email, role: user.role },
      process.env.JWT_SECRET || 'dev-secret-change-me',
      { expiresIn: '7d' },
    );
  }

  private norm(email: string) {
    return email.trim().toLowerCase();
  }

  // Create/refresh an OTP row and email the code. Only the bcrypt hash of the
  // code is stored. Rate limit: one mail per 60s per email+purpose.
  private async issueOtp(email: string, purpose: 'REGISTER' | 'RESET', name: string, pending: any = {}) {
    const existing = await this.prisma.otpCode.findUnique({
      where: { email_purpose: { email, purpose } },
    });
    if (existing) {
      const waitMs = RESEND_GAP_MS - (Date.now() - existing.lastSentAt.getTime());
      if (waitMs > 0) {
        throw new HttpException(
          `Please wait ${Math.ceil(waitMs / 1000)}s before requesting another code`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }
    const code = String(randomInt(100000, 1000000)); // 6 digits, crypto-random
    const data = {
      codeHash: await bcrypt.hash(code, 10),
      attempts: 0,
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
      lastSentAt: new Date(),
      ...pending,
    };
    await this.prisma.otpCode.upsert({
      where: { email_purpose: { email, purpose } },
      update: data,
      create: { email, purpose, ...data },
    });
    // Send the mail in the BACKGROUND: SMTP (Gmail) can take many seconds or
    // hang, and awaiting it here made the OTP request look frozen on the
    // frontend. The code is already saved, so respond now; if delivery
    // fails it is logged and the user can resend after the 60s gap.
    this.logger.log(`[otp] saved purpose=${purpose} email=${email} mailConfigured=${this.mail.configured} provider=${this.mail.provider}`);
    void this.mail
      .sendOtp(email, name, code, purpose)
      .then((r) => this.logger.log(`[otp] mail result purpose=${purpose} email=${email} sent=${r.sent} error=${r.error || 'none'}`))
      .catch((e) => this.logger.error(`[otp] mail crashed purpose=${purpose} email=${email}: ${e?.message || e}`));
    return {
      message: this.mail.configured
        ? 'OTP sent to your email. It expires in 10 minutes.'
        : 'OTP created. No mail provider is configured, so no real email was sent (dev mode: see server log).',
      email,
      expiresInSec: OTP_TTL_MS / 1000,
      mailQueued: this.mail.configured,
      // Local test only: SMTP missing + non-production. NEVER in production.
      ...(!this.mail.configured && process.env.NODE_ENV !== 'production' ? { devOtp: code } : {}),
    };
  }

  // Check a submitted code: expiry, attempt limit, hash compare.
  private async checkOtp(email: string, purpose: 'REGISTER' | 'RESET', code: string) {
    const row = await this.prisma.otpCode.findUnique({
      where: { email_purpose: { email, purpose } },
    });
    if (!row) throw new BadRequestException('No OTP requested for this email. Request a new code first.');
    if (row.expiresAt <= new Date()) {
      await this.prisma.otpCode.delete({ where: { id: row.id } });
      throw new BadRequestException('OTP expired. Request a new code.');
    }
    if (row.attempts >= MAX_ATTEMPTS) {
      await this.prisma.otpCode.delete({ where: { id: row.id } });
      throw new HttpException('Too many wrong attempts. Request a new code.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const ok = await bcrypt.compare(code, row.codeHash);
    if (!ok) {
      await this.prisma.otpCode.update({ where: { id: row.id }, data: { attempts: row.attempts + 1 } });
      throw new BadRequestException(
        `Wrong OTP code. ${MAX_ATTEMPTS - row.attempts - 1} attempt(s) left.`,
      );
    }
    return row;
  }

  // ---- OTP-verified registration ----
  // Step 1: validate, stash pending registration in OtpCode, email the code.
  // No User row exists until the code is verified in step 2.
  async requestRegisterOtp(dto: RequestOtpDto) {
    const email = this.norm(dto.email);
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      if (existing.googleId && !existing.passwordHash) {
        throw new ConflictException({
          code: 'GOOGLE_ACCOUNT',
          message: 'This email already has a Google account. Please use Continue with Google to log in.',
        });
      }
      throw new ConflictException('Email already registered. Please login.');
    }
    return this.issueOtp(email, 'REGISTER', dto.name.trim(), {
      name: dto.name.trim(),
      passwordHash: await bcrypt.hash(dto.password, 10),
      phone: dto.phone?.trim() || null,
      role: dto.role || 'PATIENT',
    });
  }

  // Step 2: verify code -> create the real user (emailVerified) -> JWT + welcome mail.
  async verifyRegisterOtp(dto: VerifyOtpDto) {
    const email = this.norm(dto.email);
    const row = await this.checkOtp(email, 'REGISTER', dto.code);
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      if (existing.googleId && !existing.passwordHash) {
        throw new ConflictException({
          code: 'GOOGLE_ACCOUNT',
          message: 'This email already has a Google account. Please use Continue with Google to log in.',
        });
      }
      throw new ConflictException('Email already registered. Please login.');
    }
    const user = await this.prisma.user.create({
      data: {
        name: row.name || email,
        email,
        passwordHash: row.passwordHash,
        phone: row.phone,
        role: row.role || 'PATIENT',
        emailVerified: true,
      },
    });
    await this.prisma.otpCode.delete({ where: { id: row.id } });
    void this.mail.welcome(user);
    return { token: this.signToken(user), user: this.publicUser(user) };
  }

  // Resend: REGISTER needs a pending registration; RESET stays generic.
  async resendOtp(dto: ResendOtpDto) {
    const email = this.norm(dto.email);
    const purpose = dto.purpose || 'REGISTER';
    const row = await this.prisma.otpCode.findUnique({
      where: { email_purpose: { email, purpose } },
    });
    if (!row) {
      if (purpose === 'REGISTER') {
        throw new BadRequestException('No pending registration for this email. Fill the register form first.');
      }
      return { message: 'If an account exists for this email, an OTP was sent.', email };
    }
    // Keep pending registration data, only the code changes.
    return this.issueOtp(email, purpose, row.name || '', {
      name: row.name, passwordHash: row.passwordHash, phone: row.phone, role: row.role,
    });
  }

  // Deprecated direct register: now just starts the OTP flow (no token).
  // Kept so old clients get a clear OTP response instead of a silent account.
  async register(dto: RegisterDto) {
    return this.requestRegisterOtp(dto);
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({ where: { email: this.norm(dto.email) } });
    // Same message for "no user" and "wrong password" so attackers
    // cannot probe which emails are registered.
    if (!user) throw new UnauthorizedException('Invalid email or password');
    if (!user.passwordHash && user.googleId) {
      // Google-created account has no password: tell the user clearly and
      // let the frontend highlight the Continue with Google button.
      throw new UnauthorizedException({
        code: 'GOOGLE_ACCOUNT',
        message: 'This account was created with Google. Please use Continue with Google to log in.',
      });
    }
    if (!user.passwordHash) throw new UnauthorizedException('Invalid email or password');
    const ok = await bcrypt.compare(dto.password, user.passwordHash);
    if (!ok) throw new UnauthorizedException('Invalid email or password');
    if (user.isBlocked) throw new UnauthorizedException('Your account is blocked by admin');
    if (!user.emailVerified) {
      throw new UnauthorizedException(
        'Email not verified. Register again to get an OTP, or use Forgot password to verify by OTP.',
      );
    }
    return { token: this.signToken(user), user: this.publicUser(user) };
  }

  // ---- Forgot / reset password by OTP ----
  // Always the same generic response, so emails cannot be probed.
  async forgotPassword(dto: ForgotPasswordDto) {
    const email = this.norm(dto.email);
    const generic = { message: 'If an account exists for this email, an OTP was sent.', email };
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !user.passwordHash || user.isBlocked) return generic;
    try {
      const issued = await this.issueOtp(email, 'RESET', user.name);
      // devOtp only ever appears in local dev without SMTP (see issueOtp).
      return { ...generic, ...(issued.devOtp ? { devOtp: issued.devOtp } : {}) };
    } catch (e: any) {
      if (e?.status === HttpStatus.TOO_MANY_REQUESTS) return generic; // rate-limited: stay generic
      throw e;
    }
  }

  async resetPassword(dto: ResetPasswordDto) {
    const email = this.norm(dto.email);
    const row = await this.checkOtp(email, 'RESET', dto.code);
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new BadRequestException('Account not found');
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await bcrypt.hash(dto.newPassword, 10),
        emailVerified: true, // OTP proved the mailbox is theirs
      },
    });
    await this.prisma.otpCode.delete({ where: { id: row.id } });
    void this.mail.passwordChanged(updated);
    return { message: 'Password reset successful. Please login with your new password.' };
  }

  async google(dto: GoogleDto) {
    const idToken = dto.idToken || dto.credential;
    if (!idToken) throw new BadRequestException('idToken is required');
    if (!process.env.GOOGLE_CLIENT_ID) {
      throw new HttpException('Google login is not configured (GOOGLE_CLIENT_ID missing)', HttpStatus.NOT_IMPLEMENTED);
    }
    // Verify the token with Google on the server - never trust a name/email
    // sent directly by the client, anyone could fake those.
    const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
    let payload: any;
    try {
      const ticket = await client.verifyIdToken({ idToken, audience: process.env.GOOGLE_CLIENT_ID });
      payload = ticket.getPayload();
    } catch {
      throw new UnauthorizedException('Invalid Google token');
    }
    if (!payload?.email) throw new UnauthorizedException('Google account has no email');
    const email = this.norm(payload.email);

    let user = await this.prisma.user.findUnique({ where: { email } });
    let linkedExisting = false;
    if (!user) {
      // Google already verified this mailbox, so no OTP needed.
      user = await this.prisma.user.create({
        data: { name: payload.name || email, email, googleId: payload.sub, role: 'PATIENT', emailVerified: true },
      });
      void this.mail.welcome(user);
    } else {
      // Email already has a password account: do NOT create a duplicate.
      // Link Google to that same account and log into it; password login
      // keeps working too.
      linkedExisting = !!user.passwordHash;
      if (!user.googleId || !user.emailVerified) {
        user = await this.prisma.user.update({
          where: { id: user.id },
          data: { googleId: payload.sub, emailVerified: true },
        });
      }
    }
    if (user.isBlocked) throw new UnauthorizedException('Your account is blocked by admin');
    return {
      token: this.signToken(user),
      user: this.publicUser(user),
      linkedExisting,
      message: linkedExisting
        ? 'Google linked to your existing account. You can log in with Google or your password.'
        : 'Logged in with Google.',
    };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { doctorProfile: true },
    });
    if (!user) throw new UnauthorizedException('User not found');
    return { ...this.publicUser(user), doctorProfile: user.doctorProfile };
  }

  // PATCH /api/auth/profile — patient (any logged-in user) updates own
  // name/phone. Email/role can never be changed here.
  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const data: any = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.phone !== undefined) data.phone = dto.phone.trim() || null;
    if (!Object.keys(data).length) throw new BadRequestException('Nothing to update');
    const user = await this.prisma.user.update({ where: { id: userId }, data });
    return { user: this.publicUser(user), message: 'Profile updated' };
  }

  // POST /api/auth/change-password — verify current password (bcrypt)
  // before setting the new one; mail a notice afterwards.
  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('User not found');
    if (!user.passwordHash) {
      throw new BadRequestException('This account uses Google login and has no password. Use Forgot Password to set one.');
    }
    const ok = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!ok) throw new UnauthorizedException('Current password is incorrect');
    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException('New password must be different from the current password');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await bcrypt.hash(dto.newPassword, 10) },
    });
    void this.mail.passwordChanged(user);
    return { message: 'Password changed successfully' };
  }
}
