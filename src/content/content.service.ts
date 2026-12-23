import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ContactDto, NewsletterDto, ValidateOfferDto } from './dto';
import { MailService } from '../mail/mail.service';

// Public site content: promo offers, notices, newsletter, contact form.
// Admin manages offers/notices and reads subscribers/messages via /api/admin/*.
@Injectable()
export class ContentService {
  private readonly logger = new Logger(ContentService.name);

  constructor(private prisma: PrismaService, private mail: MailService) {}

  // Public home-page endpoints must never 500 the page: if one query fails
  // (e.g. a schema column not pushed to the live DB yet), log it and fall
  // back to an empty/zero value so the rest of the page still renders.
  private async safe<T>(label: string, fallback: T, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      this.logger.error(`Public content query failed (${label}): ${(err as Error)?.message ?? err}`);
      return fallback;
    }
  }

  // Only offers a patient can actually use right now.
  offers() {
    return this.safe('offers', [], () =>
      this.prisma.offer.findMany({
        where: {
          isActive: true,
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        orderBy: { createdAt: 'desc' },
      }),
    );
  }

  notices() {
    return this.safe('notices', [], () =>
      this.prisma.notice.findMany({
        where: { isActive: true },
        orderBy: { createdAt: 'desc' },
      }),
    );
  }

  // Public specialties derived from approved doctor profiles only, so the
  // home page / filter list never shows a specialty with no bookable doctor.
  async specialties() {
    return this.safe('specialties', [] as { name: string; doctorCount: number }[], async () => {
      const grouped = await this.prisma.doctorProfile.groupBy({
        by: ['specialty'],
        where: { isApproved: true },
        _count: { _all: true },
      });
      return grouped
        .map((row) => ({ name: row.specialty, doctorCount: row._count._all }))
        .sort((a, b) => b.doctorCount - a.doctorCount || a.name.localeCompare(b.name));
    });
  }

  // Public aggregate counts for the home page. Counts only - no patient,
  // doctor or appointment details leave the server here.
  async stats() {
    const [doctors, specialties, appointments, completedAppointments, offers, notices] =
      await Promise.all([
        this.safe('stats.doctors', 0, () =>
          this.prisma.doctorProfile.count({ where: { isApproved: true } }),
        ),
        this.specialties(),
        this.safe('stats.appointments', 0, () =>
          this.prisma.appointment.count({ where: { status: { not: 'CANCELLED' } } }),
        ),
        this.safe('stats.completedAppointments', 0, () =>
          this.prisma.appointment.count({ where: { status: 'COMPLETED' } }),
        ),
        this.safe('stats.offers', 0, () =>
          this.prisma.offer.count({
            where: {
              isActive: true,
              OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
            },
          }),
        ),
        this.safe('stats.notices', 0, () =>
          this.prisma.notice.count({ where: { isActive: true } }),
        ),
      ]);
    return {
      doctors,
      specialties,
      specialtiesCount: specialties.length,
      appointments,
      completedAppointments,
      offers,
      notices,
    };
  }

  // Check a promo code before booking so the UI can show the discount.
  // The real discount is computed again on the server at booking time
  // (appointments.service.ts) - this endpoint alone grants nothing.
  async validateOffer(dto: ValidateOfferDto) {
    const code = dto.code.trim().toUpperCase();
    const offer = await this.prisma.offer.findUnique({ where: { code } });
    if (!offer || !offer.isActive || (offer.expiresAt && offer.expiresAt <= new Date())) {
      throw new BadRequestException('Invalid or expired promo code');
    }
    return { valid: true, discountPercent: offer.discountPercent, title: offer.title, code: offer.code };
  }

  // Idempotent: subscribing twice with the same email is not an error.
  async newsletter(dto: NewsletterDto) {
    const email = dto.email.trim().toLowerCase();
    const subscriber = await this.prisma.newsletterSubscriber.upsert({
      where: { email },
      update: {},
      create: { email },
    });
    void this.mail.newsletterWelcome(email);
    return { ...subscriber, message: 'Subscribed successfully' };
  }

  async contact(dto: ContactDto) {
    const msg = await this.prisma.contactMessage.create({
      data: {
        name: dto.name.trim(),
        email: dto.email.trim().toLowerCase(),
        phone: dto.phone?.trim() || null,
        message: dto.message.trim(),
      },
    });
    void this.mail.contactReceived(msg);
    return msg;
  }
}
