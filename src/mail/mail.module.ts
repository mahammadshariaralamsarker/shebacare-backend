import { Global, Module } from '@nestjs/common';
import { MailService } from './mail.service';

// @Global() so auth/appointments/payments/admin/content can inject
// MailService without importing MailModule everywhere.
@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}
