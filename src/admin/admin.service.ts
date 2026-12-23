import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateNoticeDto, CreateOfferDto, UpdateDoctorFlagsDto, UpdateNoticeDto, UpdateOfferDto } from './dto';
import { MailService } from '../mail/mail.service';

const appointmentInclude = {
  doctor: { include: { user: { select: { id: true, name: true, email: true } } } },
  patient: { select: { id: true, name: true, email: true } },
};
const safeUser = { id: true, name: true, email: true, phone: true, emailVerified: true, role: true, isBlocked: true, createdAt: true } as const;

// Final payable for a row: promo-discounted amount, or the doctor's fee on
// rows booked before promo codes existed (amount is null there).
const payable = (a: any) => a.amount ?? a.doctor.fee;
// Money that actually counts as income: paid and not refunded.
const isIncome = (a: any) => a.paymentStatus === 'PAID' && a.refundStatus !== 'REFUNDED';

// Calendar day in Bangladesh as "YYYY-MM-DD", whatever timezone the server
// runs in - "today's income" and "tomorrow's appointments" are Dhaka days.
function dhakaDay(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}
function dhakaTomorrow(): string {
  const [y, m, d] = dhakaDay(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

// One ledger/payment-history row shape, shared by ledger + follow-ups.
function transactionRow(a: any) {
  return {
    id: a.id,
    patient: a.patient,
    patientName: a.patientName,
    phone: a.phone,
    doctor: { id: a.doctor.id, name: a.doctor.user.name, specialty: a.doctor.specialty, fee: a.doctor.fee },
    date: a.date,
    timeSlot: a.timeSlot,
    status: a.status,
    amount: payable(a),
    discount: a.discount,
    promoCode: a.promoCode,
    paymentStatus: a.paymentStatus,
    paymentMethod: a.paymentMethod,
    paidAt: a.paidAt,
    refundStatus: a.refundStatus,
    createdAt: a.createdAt,
  };
}

@Injectable()
export class AdminService {
  constructor(private prisma: PrismaService, private mail: MailService) {}

  async stats() {
    const [totalUsers, patients, doctors, admins, totalAppointments, paidAppointments, byStatus] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { role: 'PATIENT' } }),
      this.prisma.doctorProfile.count(),
      this.prisma.user.count({ where: { role: 'ADMIN' } }),
      this.prisma.appointment.count(),
      this.prisma.appointment.findMany({ where: { paymentStatus: 'PAID' }, select: { amount: true, paymentStatus: true, refundStatus: true, doctor: { select: { fee: true } } } }),
      this.prisma.appointment.groupBy({ by: ['status'], _count: true }),
    ]);
    return {
      totalUsers, patients, doctors, admins, totalAppointments,
      paidAppointments: paidAppointments.length,
      // Revenue = final payable (after promo discount), refunded money excluded.
      totalRevenue: paidAppointments.filter(isIncome).reduce((sum, a) => sum + payable(a), 0),
      refundedAmount: paidAppointments
        .filter((a) => a.refundStatus === 'REFUNDED')
        .reduce((sum, a) => sum + payable(a), 0),
      appointmentsByStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count])),
    };
  }

  users() {
    return this.prisma.user.findMany({ select: safeUser, orderBy: { createdAt: 'desc' } });
  }

  async updateRole(admin: any, id: string, role: string) {
    if (admin.id === id) throw new BadRequestException('You cannot change your own role');
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    return this.prisma.user.update({ where: { id }, data: { role: role as any }, select: safeUser });
  }

  async updateBlock(admin: any, id: string, isBlocked: boolean) {
    if (admin.id === id) throw new BadRequestException('You cannot block yourself');
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    return this.prisma.user.update({ where: { id }, data: { isBlocked }, select: safeUser });
  }

  // Every appointment that reached Stripe (paid or session created).
  payments() {
    return this.prisma.appointment.findMany({
      where: { OR: [{ paymentStatus: 'PAID' }, { stripeSessionId: { not: null } }] },
      include: appointmentInclude, orderBy: { createdAt: 'desc' },
    });
  }

  appointments() {
    return this.prisma.appointment.findMany({ include: appointmentInclude, orderBy: { createdAt: 'desc' } });
  }

  // Role-aware dashboard numbers: each role sees only its own data.
  async dashboardStats(user: any) {
    if (user.role === 'ADMIN') return { role: 'ADMIN', ...(await this.stats()) };

    if (user.role === 'DOCTOR') {
      const where = { doctor: { userId: user.id } };
      const [total, pending, approved, completed, paid] = await Promise.all([
        this.prisma.appointment.count({ where }),
        this.prisma.appointment.count({ where: { ...where, status: { in: ['PENDING', 'PAID'] } } }),
        this.prisma.appointment.count({ where: { ...where, status: 'APPROVED' } }),
        this.prisma.appointment.count({ where: { ...where, status: 'COMPLETED' } }),
        this.prisma.appointment.findMany({ where: { ...where, paymentStatus: 'PAID' }, select: { amount: true, paymentStatus: true, refundStatus: true, doctor: { select: { fee: true } } } }),
      ]);
      return { role: 'DOCTOR', totalAppointments: total, pending, approved, completed,
               totalEarnings: paid.filter(isIncome).reduce((s, a) => s + payable(a), 0) };
    }

    const where = { patientId: user.id };
    const [total, upcoming, completed, cancelled] = await Promise.all([
      this.prisma.appointment.count({ where }),
      this.prisma.appointment.count({ where: { ...where, status: { in: ['PENDING', 'PAID', 'APPROVED'] } } }),
      this.prisma.appointment.count({ where: { ...where, status: 'COMPLETED' } }),
      this.prisma.appointment.count({ where: { ...where, status: 'CANCELLED' } }),
    ]);
    return { role: 'PATIENT', totalAppointments: total, upcoming, completed, cancelled };
  }

  // ---- Ledger: every appointment as a money row + income summary ----
  async ledger() {
    const [rows, doctorProfiles] = await Promise.all([
      this.prisma.appointment.findMany({ include: appointmentInclude, orderBy: { createdAt: 'desc' } }),
      this.prisma.doctorProfile.findMany({ select: { id: true, specialty: true, fee: true, user: { select: { name: true } } } }),
    ]);

    const today = dhakaDay(new Date());
    const thisMonth = today.slice(0, 7); // "YYYY-MM"
    // paidAt is null on rows paid before it existed; fall back to createdAt.
    const paidDay = (a: any) => dhakaDay(a.paidAt ?? a.createdAt);
    const income = rows.filter(isIncome);
    const unpaid = rows.filter(
      (a) => a.paymentStatus === 'UNPAID' && !['CANCELLED', 'COMPLETED'].includes(a.status),
    );

    const perDoctor = doctorProfiles
      .map((d) => {
        const own = rows.filter((a) => a.doctorId === d.id);
        return {
          doctorId: d.id,
          name: d.user.name,
          specialty: d.specialty,
          appointments: own.length,
          paidAppointments: own.filter((a) => a.paymentStatus === 'PAID').length,
          earnings: own.filter(isIncome).reduce((sum, a) => sum + payable(a), 0),
        };
      })
      .sort((a, b) => b.earnings - a.earnings);

    return {
      summary: {
        totalIncome: income.reduce((sum, a) => sum + payable(a), 0),
        todayIncome: income.filter((a) => paidDay(a) === today).reduce((sum, a) => sum + payable(a), 0),
        monthIncome: income.filter((a) => paidDay(a).startsWith(thisMonth)).reduce((sum, a) => sum + payable(a), 0),
        totalTransactions: rows.length,
        paidCount: rows.filter((a) => a.paymentStatus === 'PAID').length,
        unpaidCount: unpaid.length,
        refundedAmount: rows
          .filter((a) => a.refundStatus === 'REFUNDED')
          .reduce((sum, a) => sum + payable(a), 0),
        pendingAmount: unpaid.reduce((sum, a) => sum + payable(a), 0),
      },
      perDoctor,
      transactions: rows.map(transactionRow),
    };
  }

  async updateRefund(id: string, refundStatus: string) {
    const appt = await this.prisma.appointment.findUnique({ where: { id } });
    if (!appt) throw new NotFoundException('Appointment not found');
    return this.prisma.appointment.update({
      where: { id }, data: { refundStatus }, include: appointmentInclude,
    });
  }

  // ---- Offers CRUD (public side is GET /api/offers) ----
  offers() {
    return this.prisma.offer.findMany({ orderBy: { createdAt: 'desc' } });
  }

  async createOffer(dto: CreateOfferDto) {
    try {
      return await this.prisma.offer.create({
        data: {
          title: dto.title.trim(),
          description: dto.description?.trim() || null,
          code: dto.code.trim().toUpperCase(),
          discountPercent: dto.discountPercent,
          expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
          isActive: dto.isActive ?? true,
        },
      });
    } catch (e: any) {
      if (e?.code === 'P2002') throw new ConflictException('An offer with this code already exists');
      throw e;
    }
  }

  async updateOffer(id: string, dto: UpdateOfferDto) {
    const offer = await this.prisma.offer.findUnique({ where: { id } });
    if (!offer) throw new NotFoundException('Offer not found');
    try {
      return await this.prisma.offer.update({
        where: { id },
        data: {
          ...(dto.title !== undefined && { title: dto.title.trim() }),
          ...(dto.description !== undefined && { description: dto.description.trim() || null }),
          ...(dto.code !== undefined && { code: dto.code.trim().toUpperCase() }),
          ...(dto.discountPercent !== undefined && { discountPercent: dto.discountPercent }),
          ...(dto.expiresAt !== undefined && { expiresAt: new Date(dto.expiresAt) }),
          ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        },
      });
    } catch (e: any) {
      if (e?.code === 'P2002') throw new ConflictException('An offer with this code already exists');
      throw e;
    }
  }

  async deleteOffer(id: string) {
    const offer = await this.prisma.offer.findUnique({ where: { id } });
    if (!offer) throw new NotFoundException('Offer not found');
    await this.prisma.offer.delete({ where: { id } });
    return { message: 'Offer deleted' };
  }

  // ---- Notices CRUD (public side is GET /api/notices) ----
  notices() {
    return this.prisma.notice.findMany({ orderBy: { createdAt: 'desc' } });
  }

  createNotice(dto: CreateNoticeDto) {
    return this.prisma.notice.create({
      data: { title: dto.title.trim(), body: dto.body.trim(), isActive: dto.isActive ?? true },
    });
  }

  async updateNotice(id: string, dto: UpdateNoticeDto) {
    const notice = await this.prisma.notice.findUnique({ where: { id } });
    if (!notice) throw new NotFoundException('Notice not found');
    return this.prisma.notice.update({
      where: { id },
      data: {
        ...(dto.title !== undefined && { title: dto.title.trim() }),
        ...(dto.body !== undefined && { body: dto.body.trim() }),
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      },
    });
  }

  async deleteNotice(id: string) {
    const notice = await this.prisma.notice.findUnique({ where: { id } });
    if (!notice) throw new NotFoundException('Notice not found');
    await this.prisma.notice.delete({ where: { id } });
    return { message: 'Notice deleted' };
  }

  // ---- Doctor profiles: featured / approved flags ----
  doctors() {
    return this.prisma.doctorProfile.findMany({
      include: {
        user: { select: { id: true, name: true, email: true, phone: true, role: true, isBlocked: true } },
        _count: { select: { appointments: true } },
      },
      orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async updateDoctorFlags(id: string, dto: UpdateDoctorFlagsDto) {
    if (dto.isFeatured === undefined && dto.isApproved === undefined) {
      throw new BadRequestException('Send isFeatured and/or isApproved');
    }
    const doctor = await this.prisma.doctorProfile.findUnique({ where: { id } });
    if (!doctor) throw new NotFoundException('Doctor profile not found');
    return this.prisma.doctorProfile.update({
      where: { id },
      data: {
        ...(dto.isFeatured !== undefined && { isFeatured: dto.isFeatured }),
        ...(dto.isApproved !== undefined && { isApproved: dto.isApproved }),
      },
      include: { user: { select: { id: true, name: true, email: true, role: true, isBlocked: true } } },
    });
  }

  // ---- Follow-up lists for reminder mail / calls ----
  // Real SMTP mail now: POST /api/admin/followups/send emails patients.
  // (The admin UI mailto: template still works as a manual fallback.)
  private async followupsRaw() {
    const [upcomingTomorrow, unpaid, completedFollowUp] = await Promise.all([
      this.prisma.appointment.findMany({
        where: { date: dhakaTomorrow(), status: { in: ['PENDING', 'PAID', 'APPROVED'] } },
        include: appointmentInclude,
        orderBy: { timeSlot: 'asc' },
      }),
      this.prisma.appointment.findMany({
        where: { paymentStatus: 'UNPAID', status: { notIn: ['CANCELLED', 'COMPLETED'] } },
        include: appointmentInclude,
        orderBy: { date: 'asc' },
      }),
      this.prisma.appointment.findMany({
        where: { status: 'COMPLETED' },
        include: appointmentInclude,
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
    ]);
    return { upcomingTomorrow, unpaid, completedFollowUp };
  }

  async followups() {
    const raw = await this.followupsRaw();
    return {
      upcomingTomorrow: raw.upcomingTomorrow.map(transactionRow),
      unpaid: raw.unpaid.map(transactionRow),
      completedFollowUp: raw.completedFollowUp.map(transactionRow),
    };
  }

  // Admin trigger: actually email follow-up reminders (real SMTP mail,
  // not mailto). kind: upcoming (tomorrow) | unpaid | completed | all.
  async sendFollowups(kind = 'upcoming') {
    const lists = await this.followupsRaw();
    const jobs: { appt: any; kind: string }[] = [];
    if (kind === 'upcoming' || kind === 'all') lists.upcomingTomorrow.forEach((a: any) => jobs.push({ appt: a, kind: 'upcoming' }));
    if (kind === 'unpaid' || kind === 'all') lists.unpaid.forEach((a: any) => jobs.push({ appt: a, kind: 'unpaid' }));
    if (kind === 'completed' || kind === 'all') lists.completedFollowUp.forEach((a: any) => jobs.push({ appt: a, kind: 'completed' }));
    let sent = 0;
    let dev = 0;
    let failed = 0;
    for (const j of jobs) {
      const r = await this.mail.followupReminder(j.appt, j.kind);
      if (r.sent) sent++;
      else if (r.dev) dev++;
      else failed++;
    }
    return {
      kind,
      total: jobs.length,
      sent,
      devLogged: dev, // SMTP not configured: logged only, not emailed
      failed,
      mailConfigured: this.mail.configured,
      message: this.mail.configured
        ? `Follow-up mail sent to ${sent}/${jobs.length} patient(s).`
        : 'SMTP not configured in backend .env, so no real email was sent (dev log only).',
    };
  }

  // ---- Newsletter + contact inbox ----
  newsletter() {
    return this.prisma.newsletterSubscriber.findMany({ orderBy: { createdAt: 'desc' } });
  }

  contactMessages() {
    return this.prisma.contactMessage.findMany({ orderBy: { createdAt: 'desc' } });
  }

  async markContactRead(id: string) {
    const message = await this.prisma.contactMessage.findUnique({ where: { id } });
    if (!message) throw new NotFoundException('Contact message not found');
    return this.prisma.contactMessage.update({ where: { id }, data: { isRead: true } });
  }
}
