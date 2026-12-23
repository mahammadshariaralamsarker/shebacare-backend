import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateAppointmentDto } from './dto';
import { MailService } from '../mail/mail.service';

const appointmentInclude = {
  doctor: { include: { user: { select: { id: true, name: true, email: true } } } },
  patient: { select: { id: true, name: true, email: true } },
};

@Injectable()
export class AppointmentsService {
  constructor(private prisma: PrismaService, private mail: MailService) {}

  async create(patient: any, dto: CreateAppointmentDto) {
    const doctor = await this.prisma.doctorProfile.findUnique({ where: { id: dto.doctorId } });
    if (!doctor) throw new NotFoundException('Doctor not found');

    // Business rule: NO DOUBLE BOOKING.
    // The same doctor + date + time slot can have only one active booking.
    // Cancelled appointments are excluded, so cancelling frees the slot
    // for another patient (that is why there is no DB unique constraint).
    const clash = await this.prisma.appointment.findFirst({
      where: {
        doctorId: dto.doctorId, date: dto.date, timeSlot: dto.timeSlot,
        status: { not: 'CANCELLED' },
      },
    });
    if (clash) throw new ConflictException('This time slot is already booked for this doctor');

    // Promo code: the discount is computed HERE from the offer row, never
    // from a client-sent amount. No code = full fee.
    const { promoCode, ...booking } = dto;
    let amount = doctor.fee;
    let discount = 0;
    let appliedCode: string | null = null;
    if (promoCode?.trim()) {
      appliedCode = promoCode.trim().toUpperCase();
      const offer = await this.prisma.offer.findUnique({ where: { code: appliedCode } });
      if (!offer || !offer.isActive || (offer.expiresAt && offer.expiresAt <= new Date())) {
        throw new BadRequestException('Invalid or expired promo code');
      }
      discount = Math.round((doctor.fee * offer.discountPercent) / 100);
      amount = doctor.fee - discount;
    }

    const created = await this.prisma.appointment.create({
      data: {
        patientId: patient.id, ...booking,
        patientName: dto.patientName.trim(),
        phone: dto.phone.trim(),
        reference: dto.reference?.trim() || null,
        address: dto.address?.trim() || null,
        amount, discount, promoCode: appliedCode,
        status: 'PENDING', paymentStatus: 'UNPAID',
      },
      include: appointmentInclude,
    });
    // Mail patient + doctor (fire-and-forget: mail never blocks booking).
    void this.mail.appointmentBooked(created);
    return created;
  }

  // Role-aware list: patient sees own, doctor sees own patients, admin sees all.
  async findMine(user: any) {
    const where: any =
      user.role === 'ADMIN' ? {} :
      user.role === 'DOCTOR' ? { doctor: { userId: user.id } } :
      { patientId: user.id };
    return this.prisma.appointment.findMany({
      where, include: appointmentInclude, orderBy: { createdAt: 'desc' },
    });
  }

  private async getOwned(user: any, id: string) {
    const appt = await this.prisma.appointment.findUnique({ where: { id }, include: appointmentInclude });
    if (!appt) throw new NotFoundException('Appointment not found');
    const isOwner = appt.patientId === user.id || appt.doctor.userId === user.id;
    if (user.role !== 'ADMIN' && !isOwner) {
      throw new ForbiddenException('You can only access your own appointments');
    }
    return appt;
  }

  async findOne(user: any, id: string) {
    return this.getOwned(user, id);
  }

  // Status flow: PENDING -> PAID (Stripe verify) -> APPROVED -> COMPLETED,
  // or CANCELLED. Who may move it depends on the role:
  // patient: cancel own only. doctor: approve/complete/cancel own. admin: any.
  async updateStatus(user: any, id: string, status: string) {
    const appt = await this.getOwned(user, id);

    if (user.role === 'PATIENT' && status !== 'CANCELLED') {
      throw new ForbiddenException('Patients can only cancel their appointment');
    }
    if (user.role === 'DOCTOR' && !['APPROVED', 'COMPLETED', 'CANCELLED'].includes(status)) {
      throw new ForbiddenException('Doctors can approve, complete or cancel appointments');
    }
    if (['COMPLETED', 'CANCELLED'].includes(appt.status) && user.role !== 'ADMIN') {
      throw new BadRequestException(`A ${appt.status.toLowerCase()} appointment cannot be changed`);
    }
    if (status === 'COMPLETED' && appt.status !== 'APPROVED' && appt.status !== 'PAID' && user.role !== 'ADMIN') {
      throw new BadRequestException('Only an approved/paid appointment can be completed');
    }

    const updated = await this.prisma.appointment.update({
      where: { id }, data: { status: status as any }, include: appointmentInclude,
    });
    void this.mail.appointmentStatusChanged(updated);
    return updated;
  }

  async remove(user: any, id: string) {
    const appt = await this.getOwned(user, id);
    await this.prisma.appointment.delete({ where: { id } });
    void this.mail.appointmentStatusChanged({ ...appt, status: 'CANCELLED' });
    return { message: 'Appointment deleted' };
  }
}
