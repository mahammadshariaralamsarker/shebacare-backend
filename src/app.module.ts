import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { DoctorsModule } from './doctors/doctors.module';
import { AppointmentsModule } from './appointments/appointments.module';
import { PaymentsModule } from './payments/payments.module';
import { AdminModule } from './admin/admin.module';
import { ContentModule } from './content/content.module';
import { MailModule } from './mail/mail.module';

@Module({
  imports: [PrismaModule, MailModule, AuthModule, DoctorsModule, AppointmentsModule, PaymentsModule, AdminModule, ContentModule],
  controllers: [AppController],
})
export class AppModule {}
