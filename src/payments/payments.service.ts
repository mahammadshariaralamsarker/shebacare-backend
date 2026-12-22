import { BadRequestException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import Stripe from 'stripe';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PaymentsService {
  constructor(private prisma: PrismaService) {}

  private stripe(): Stripe {
    if (!process.env.STRIPE_SECRET_KEY) {
      throw new HttpException(
        'Stripe is not configured (STRIPE_SECRET_KEY missing). Add a sandbox/test key to .env',
        HttpStatus.NOT_IMPLEMENTED,
      );
    }
    return new Stripe(process.env.STRIPE_SECRET_KEY);
  }

  // Step 1: create a Stripe Checkout session (sandbox). The amount comes
  // from the doctor's fee in OUR database, never from the client - otherwise
  // a patient could pay 1 taka for a 1000 taka visit.
  async checkout(user: any, appointmentId: string) {
    const appt = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: { doctor: { include: { user: { select: { name: true } } } } },
    });
    if (!appt) throw new NotFoundException('Appointment not found');
    if (appt.patientId !== user.id) throw new ForbiddenException('You can only pay for your own appointment');
    if (appt.status === 'CANCELLED') throw new BadRequestException('Cannot pay for a cancelled appointment');
    if (appt.paymentStatus === 'PAID') throw new BadRequestException('This appointment is already paid');

    const clientUrl = (process.env.CLIENT_URL || 'http://localhost:3000').split(',')[0];
    const session = await this.stripe().checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      line_items: [{
        quantity: 1,
        price_data: {
          currency: process.env.STRIPE_CURRENCY || 'bdt',
          unit_amount: appt.doctor.fee * 100, // Stripe counts in smallest unit (poisha/cents)
          product_data: { name: `Appointment with ${appt.doctor.user.name}`, description: `${appt.date} at ${appt.timeSlot}` },
        },
      }],
      // metadata links the Stripe session back to our appointment row.
      metadata: { appointmentId: appt.id, patientId: user.id },
      success_url: `${clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}&appointmentId=${appt.id}`,
      cancel_url: `${clientUrl}/payment/cancel?appointmentId=${appt.id}`,
    });

    await this.prisma.appointment.update({ where: { id: appt.id }, data: { stripeSessionId: session.id } });
    return { url: session.url, sessionId: session.id };
  }

  private async markPaid(appointmentId: string, sessionId: string) {
    const appt = await this.prisma.appointment.findUnique({ where: { id: appointmentId } });
    if (!appt) throw new NotFoundException('Appointment not found');
    if (appt.paymentStatus === 'PAID') return appt; // idempotent: verify/webhook may both fire
    return this.prisma.appointment.update({
      where: { id: appointmentId },
      data: {
        paymentStatus: 'PAID',
        stripeSessionId: sessionId,
        // Only move PENDING -> PAID; never overwrite APPROVED/COMPLETED.
        status: appt.status === 'PENDING' ? 'PAID' : appt.status,
      },
    });
  }

  // Step 2: after Stripe redirects back, verify ON THE SERVER.
  // The success page alone proves nothing - anyone can open that URL.
  async verify(user: any, sessionId: string) {
    const session = await this.stripe().checkout.sessions.retrieve(sessionId);
    const appointmentId = session.metadata?.appointmentId;
    if (!appointmentId) throw new BadRequestException('Session is not linked to an appointment');
    if (user.role !== 'ADMIN' && session.metadata?.patientId !== user.id) {
      throw new ForbiddenException('This payment session belongs to another patient');
    }
    if (session.payment_status !== 'paid') {
      return { paid: false, paymentStatus: session.payment_status, appointmentId };
    }
    const appointment = await this.markPaid(appointmentId, session.id);
    return { paid: true, appointment };
  }

  // Optional but recommended: Stripe calls this directly, so payment is
  // recorded even if the patient closes the browser before redirecting back.
  async webhook(rawBody: Buffer, signature: string) {
    if (!process.env.STRIPE_WEBHOOK_SECRET) {
      throw new HttpException('Stripe webhook is not configured (STRIPE_WEBHOOK_SECRET missing)', HttpStatus.NOT_IMPLEMENTED);
    }
    let event: Stripe.Event;
    try {
      event = this.stripe().webhooks.constructEvent(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET);
    } catch {
      throw new BadRequestException('Invalid webhook signature');
    }
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.metadata?.appointmentId && session.payment_status === 'paid') {
        await this.markPaid(session.metadata.appointmentId, session.id);
      }
    }
    return { received: true };
  }
}
