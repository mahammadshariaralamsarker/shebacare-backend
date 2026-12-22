import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import * as jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { PrismaService } from '../prisma/prisma.service';
import { GoogleDto, LoginDto, RegisterDto } from './dto';

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService) {}

  // Never send passwordHash / googleId to the client.
  private publicUser(user: any) {
    return { id: user.id, name: user.name, email: user.email, role: user.role, isBlocked: user.isBlocked, createdAt: user.createdAt };
  }

  private signToken(user: any) {
    // Token carries only identity + role; secret stays in env, never in code.
    return jwt.sign(
      { sub: user.id, email: user.email, role: user.role },
      process.env.JWT_SECRET || 'dev-secret-change-me',
      { expiresIn: '7d' },
    );
  }

  async register(dto: RegisterDto) {
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existing) throw new ConflictException('Email already registered');
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = await this.prisma.user.create({
      data: { name: dto.name, email: dto.email, passwordHash, role: dto.role || 'PATIENT' },
    });
    return { token: this.signToken(user), user: this.publicUser(user) };
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    // Same message for "no user" and "wrong password" so attackers
    // cannot probe which emails are registered.
    if (!user || !user.passwordHash) throw new UnauthorizedException('Invalid email or password');
    const ok = await bcrypt.compare(dto.password, user.passwordHash);
    if (!ok) throw new UnauthorizedException('Invalid email or password');
    if (user.isBlocked) throw new UnauthorizedException('Your account is blocked by admin');
    return { token: this.signToken(user), user: this.publicUser(user) };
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

    let user = await this.prisma.user.findUnique({ where: { email: payload.email } });
    if (!user) {
      user = await this.prisma.user.create({
        data: { name: payload.name || payload.email, email: payload.email, googleId: payload.sub, role: 'PATIENT' },
      });
    } else if (!user.googleId) {
      user = await this.prisma.user.update({ where: { id: user.id }, data: { googleId: payload.sub } });
    }
    if (user.isBlocked) throw new UnauthorizedException('Your account is blocked by admin');
    return { token: this.signToken(user), user: this.publicUser(user) };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { doctorProfile: true },
    });
    if (!user) throw new UnauthorizedException('User not found');
    return { ...this.publicUser(user), doctorProfile: user.doctorProfile };
  }
}
