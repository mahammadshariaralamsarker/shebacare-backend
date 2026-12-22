import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const appointmentInclude = {
  doctor: { include: { user: { select: { id: true, name: true, email: true } } } },
  patient: { select: { id: true, name: true, email: true } },
};
const safeUser = { id: true, name: true, email: true, role: true, isBlocked: true, createdAt: true } as const;

@Injectable()
export class AdminService {
  constructor(private prisma: PrismaService) {}

  async stats() {
    const [totalUsers, patients, doctors, admins, totalAppointments, paidAppointments] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { role: 'PATIENT' } }),
      this.prisma.doctorProfile.count(),
      this.prisma.user.count({ where: { role: 'ADMIN' } }),
      this.prisma.appointment.count(),
      this.prisma.appointment.findMany({ where: { paymentStatus: 'PAID' }, include: { doctor: { select: { fee: true } } } }),
    ]);
    const byStatus = await this.prisma.appointment.groupBy({ by: ['status'], _count: true });
    return {
      totalUsers, patients, doctors, admins, totalAppointments,
      paidAppointments: paidAppointments.length,
      totalRevenue: paidAppointments.reduce((sum, a) => sum + a.doctor.fee, 0),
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
        this.prisma.appointment.findMany({ where: { ...where, paymentStatus: 'PAID' }, include: { doctor: { select: { fee: true } } } }),
      ]);
      return { role: 'DOCTOR', totalAppointments: total, pending, approved, completed,
               totalEarnings: paid.reduce((s, a) => s + a.doctor.fee, 0) };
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
}
