import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

// @Global() so every feature module can inject PrismaService
// without importing PrismaModule again and again.
@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class PrismaModule {}
