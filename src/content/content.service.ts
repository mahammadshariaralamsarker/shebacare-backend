import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ContactDto, NewsletterDto, ValidateOfferDto } from './dto';
import { MailService } from '../mail/mail.service';

// Public site content: promo offers, notices, newsletter, contact form.
// Admin manages offers/notices and reads subscribers/messages via /api/admin/*.
@Injectable()
export class ContentService {
  constructor(private prisma: PrismaService, private mail: MailService) {}

  // Only offers a patient can actually use right now.
  offers() {
    return this.prisma.offer.findMany({
      where: {
        isActive: true,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  notices() {
    return this.prisma.notice.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  // Public specialties derived from approved doctor profiles only, so the
  // home page / filter list never shows a specialty with no bookable doctor.
  async specialties() {
    const grouped = await this.prisma.doctorProfile.groupBy({
      by: ['specialty'],
      where: { isApproved: true },
      _count: { _all: true },
    });
    return grouped
      .map((row) => ({ name: row.specialty, doctorCount: row._count._all }))
      .sort((a, b) => b.doctorCount - a.doctorCount || a.name.localeCompare(b.name));
  }

  // Public aggregate counts for the home page. Counts only - no patient,
  // doctor or appointment details leave the server here.
  async stats() {
    const [doctors, specialties, appointments, completedAppointments, offers, notices] =
      await Promise.all([
        this.prisma.doctorProfile.count({ where: { isApproved: true } }),
        this.specialties(),
        this.prisma.appointment.count({ where: { status: { not: 'CANCELLED' } } }),
        this.prisma.appointment.count({ where: { status: 'COMPLETED' } }),
        this.prisma.offer.count({
          where: {
            isActive: true,
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          },
        }),
        this.prisma.notice.count({ where: { isActive: true } }),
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
