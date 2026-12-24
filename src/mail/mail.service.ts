import { Injectable, Logger } from '@nestjs/common';

// nodemailer ships no bundled types we rely on; require() keeps the build
// working without @types/nodemailer. User runs `npm install` once.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const nodemailer = require('nodemailer');

export interface MailResult {
  sent: boolean;
  dev?: boolean; // true when SMTP is not configured (mail only logged)
  error?: string;
}

const esc = (v: any) =>
  String(v ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]),
  );

// Real email sending. Provider priority (with fallback to the next one
// if a provider fails):
//  1. Brevo HTTPS API  (BREVO_API_KEY)  — works on Render FREE tier.
//  2. Gmail API over HTTPS (GMAIL_CLIENT_ID + GMAIL_CLIENT_SECRET +
//     GMAIL_REFRESH_TOKEN) — free, no new account, works on Render FREE.
//     Setup steps are in README ("Email on Render free").
//  3. Resend HTTPS API (RESEND_API_KEY) — works on Render FREE tier.
//  4. SMTP (Gmail App Password: SMTP_HOST=smtp.gmail.com, SMTP_PORT=587,
//     SMTP_USER=your@gmail.com, SMTP_PASS=<16-char app password>).
// IMPORTANT: Render free web services BLOCK outbound SMTP ports 25/465/587,
// so Gmail SMTP silently times out there no matter how correct the password
// is — production on Render free MUST use an HTTPS API provider above.
// If no provider env is set the app still runs: mails are logged, never
// thrown, so booking/payment flows never break because of mail. In dev
// (non-production) the OTP is also written to the server log.
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  constructor() {
    // Startup diagnostics (no secrets): which providers Render actually sees.
    const from = this.fromParts();
    this.logger.log(
      `[mail] providers=[${this.providers.join(',') || 'none'}] from="${from.name} <${from.email}>" ` +
        `BREVO_API_KEY=${process.env.BREVO_API_KEY ? 'set' : 'missing'} MAIL_FROM=${process.env.MAIL_FROM ? 'set' : 'missing'}`,
    );
  }

  private transporter: any = null;
  private gmailAccessToken: { token: string; expiresAt: number } | null = null;
  private gmailSender: string | null = null;

  private get providers(): Array<'brevo' | 'gmail' | 'resend' | 'smtp'> {
    const list: Array<'brevo' | 'gmail' | 'resend' | 'smtp'> = [];
    if (process.env.BREVO_API_KEY) list.push('brevo');
    if (process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN) list.push('gmail');
    if (process.env.RESEND_API_KEY) list.push('resend');
    if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) list.push('smtp');
    return list;
  }

  get provider(): 'gmail' | 'brevo' | 'resend' | 'smtp' | 'none' {
    return this.providers[0] ?? 'none';
  }

  get configured(): boolean {
    return this.provider !== 'none';
  }

  // "ShebaCare <a@b.com>" -> { name, email }; bare email also works.
  private fromParts() {
    const raw = process.env.MAIL_FROM || `ShebaCare <${process.env.SMTP_USER || 'onboarding@resend.dev'}>`;
    const m = raw.match(/^\s*(.*?)\s*<\s*([^>]+)\s*>\s*$/);
    return m ? { name: m[1] || 'ShebaCare', email: m[2] } : { name: 'ShebaCare', email: raw.trim() };
  }


  // Gmail API (HTTPS, port 443) — bypasses Render free SMTP block.
  // Refresh token -> short-lived access token (cached until ~1 min before expiry).
  private async gmailToken(): Promise<string> {
    if (this.gmailAccessToken && this.gmailAccessToken.expiresAt > Date.now() + 60_000) {
      return this.gmailAccessToken.token;
    }
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.GMAIL_CLIENT_ID as string,
        client_secret: process.env.GMAIL_CLIENT_SECRET as string,
        refresh_token: process.env.GMAIL_REFRESH_TOKEN as string,
        grant_type: 'refresh_token',
      }),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      throw new Error(`Gmail token refresh HTTP ${res.status}: ${data.error_description || data.error || 'failed'} (refresh token expired/revoked? redo README setup)`);
    }
    this.gmailAccessToken = { token: data.access_token, expiresAt: Date.now() + (data.expires_in || 3600) * 1000 };
    return data.access_token;
  }

  private async sendViaGmail(to: string, subject: string, html: string): Promise<void> {
    const token = await this.gmailToken();
    // Sender must be the authorized Gmail account. MAIL_FROM/SMTP_USER if set,
    // otherwise ask Gmail profile once and cache it.
    let fromEmail = this.fromParts().email;
    if (!fromEmail || fromEmail === 'onboarding@resend.dev') {
      if (!this.gmailSender) {
        const prof = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data: any = await prof.json().catch(() => ({}));
        if (!prof.ok || !data.emailAddress) throw new Error(`Gmail profile HTTP ${prof.status}`);
        this.gmailSender = data.emailAddress;
      }
      fromEmail = this.gmailSender as string;
    }
    const mime = [
      `From: ShebaCare <${fromEmail}>`,
      `To: ${to}`,
      `Subject: =?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=UTF-8',
      '',
      html,
    ].join('\r\n');
    const raw = Buffer.from(mime, 'utf8').toString('base64url');
    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw }),
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      if (res.status === 401) this.gmailAccessToken = null; // force refresh next time
      throw new Error(`Gmail API HTTP ${res.status}: ${detail}`);
    }
  }

  private async sendViaHttps(provider: 'brevo' | 'resend', to: string, subject: string, html: string): Promise<void> {
    const from = this.fromParts();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    try {
      const res =
        provider === 'brevo'
          ? await fetch('https://api.brevo.com/v3/smtp/email', {
              method: 'POST',
              signal: ctrl.signal,
              headers: { 'api-key': process.env.BREVO_API_KEY as string, 'Content-Type': 'application/json' },
              body: JSON.stringify({ sender: from, to: [{ email: to }], subject, htmlContent: html }),
            })
          : await fetch('https://api.resend.com/emails', {
              method: 'POST',
              signal: ctrl.signal,
              headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ from: `${from.name} <${from.email}>`, to: [to], subject, html }),
            });
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      this.logger.log(`[mail] ${provider} API HTTP ${res.status} to=${to} from=${from.email} response=${detail || '(empty)'}`);
      if (!res.ok) {
        throw new Error(`${provider} API HTTP ${res.status}: ${detail}`);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  private transport() {
    if (!this.transporter) {
      const port = Number(process.env.SMTP_PORT || 587);
      this.transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465, // 465 = implicit TLS, 587 = STARTTLS
        // Gmail shows app passwords in 4-char groups; strip spaces if pasted as shown.
        auth: { user: process.env.SMTP_USER, pass: String(process.env.SMTP_PASS || '').replace(/\s+/g, '') },
        // Hard timeouts: without these a stalled SMTP connection hangs the
        // send forever. Pool lets parallel mails reuse connections.
        pool: true,
        maxConnections: 3,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
    }
    return this.transporter;
  }

  async send(to: string, subject: string, html: string): Promise<MailResult> {
    if (!to) return { sent: false, error: 'no recipient' };
    if (!this.configured) {
      this.logger.warn(`[mail:dev] No mail provider configured — would send to ${to}: "${subject}"`);
      return { sent: false, dev: true };
    }
    // Never log the subject verbatim: OTP mails carry the code in it.
    this.logger.log(`[mail] sending to=${to} providers=[${this.providers.join(',')}]`);
    let lastError: any = null;
    for (const provider of this.providers) {
      try {
        if (provider === 'gmail') {
          await this.sendViaGmail(to, subject, html);
        } else if (provider === 'brevo' || provider === 'resend') {
          await this.sendViaHttps(provider, to, subject, html);
        } else {
          await this.transport().sendMail({
            from: process.env.MAIL_FROM || `ShebaCare <${process.env.SMTP_USER}>`,
            to,
            subject,
            html,
          });
        }
        this.logger.log(`Mail sent via ${provider} to ${to}: "${subject}"`);
        return { sent: true };
      } catch (e: any) {
        // Try the next configured provider instead of giving up.
        lastError = e;
        this.logger.error(`Mail failed via ${provider} to ${to}: [${e?.code || e?.responseCode || 'ERR'}] ${e?.message || e}`);
      }
    }
    // Never crash the caller (booking/payment) because mail failed.
    return { sent: false, error: lastError?.message || 'mail failed' };
  }

  private layout(title: string, body: string): string {
    return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px;color:#0f172a">
      <h2 style="color:#047857;margin:0 0 4px">ShebaCare</h2>
      <h3 style="margin:0 0 16px">${esc(title)}</h3>
      ${body}
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0"/>
      <p style="font-size:12px;color:#64748b">ShebaCare — doctor appointment booking. This is an automatic email, please do not reply with passwords or OTP codes.</p>
    </div>`;
  }

  private apptLines(appt: any): string {
    const doctorName = appt?.doctor?.user?.name || 'Doctor';
    const amount = appt?.amount ?? appt?.doctor?.fee;
    return `<ul>
      <li><b>Doctor:</b> ${esc(doctorName)}${appt?.doctor?.specialty ? ` (${esc(appt.doctor.specialty)})` : ''}</li>
      <li><b>Patient:</b> ${esc(appt?.patientName || appt?.patient?.name || '')}</li>
      <li><b>Date:</b> ${esc(appt?.date)} &nbsp; <b>Time:</b> ${esc(appt?.timeSlot)}</li>
      <li><b>Status:</b> ${esc(appt?.status)} &nbsp; <b>Payment:</b> ${esc(appt?.paymentStatus)}</li>
      ${amount != null ? `<li><b>Amount:</b> ${esc(amount)} BDT${appt?.discount ? ` (discount ${esc(appt.discount)} BDT${appt?.promoCode ? `, code ${esc(appt.promoCode)}` : ''})` : ''}</li>` : ''}
      ${appt?.phone ? `<li><b>Phone:</b> ${esc(appt.phone)}</li>` : ''}
    </ul>`;
  }

  // ---- OTP / account mails ----
  async sendOtp(email: string, name: string, code: string, purpose: 'REGISTER' | 'RESET'): Promise<MailResult> {
    const title = purpose === 'REGISTER' ? 'Verify your ShebaCare account' : 'Reset your ShebaCare password';
    if (!this.configured && process.env.NODE_ENV !== 'production') {
      // Dev only: OTP in server log so local test works without SMTP.
      this.logger.warn(`[mail:dev] OTP for ${email} (${purpose}): ${code}`);
    }
    return this.send(email, `${code} is your ShebaCare verification code`, this.layout(title, `
      <p>Hello ${esc(name || '')},</p>
      <p>Your one-time verification code (OTP) is:</p>
      <p style="font-size:32px;font-weight:bold;letter-spacing:6px;color:#047857">${esc(code)}</p>
      <p>This code expires in <b>10 minutes</b>. Never share it with anyone — ShebaCare will never ask for it by phone or message.</p>`));
  }

  welcome(user: any) {
    return this.send(user.email, 'Welcome to ShebaCare', this.layout('Welcome to ShebaCare', `
      <p>Hello ${esc(user.name)},</p>
      <p>Your email is verified and your ShebaCare account is ready. You can now book doctor appointments, pay online, and track visits from your dashboard.</p>`));
  }

  passwordChanged(user: any) {
    return this.send(user.email, 'Your ShebaCare password was changed', this.layout('Password changed', `
      <p>Hello ${esc(user.name)}, your ShebaCare password was just reset. If this was not you, contact us immediately.</p>`));
  }

  // ---- Appointment mails (patient + doctor) ----
  async appointmentBooked(appt: any) {
    const lines = this.apptLines(appt);
    const results = await Promise.all([
      this.send(appt.patient?.email, 'Appointment booked — ShebaCare', this.layout('Appointment booked', `
        <p>Your appointment request is received. Please complete payment (if not paid) and arrive 10 minutes early.</p>${lines}`)),
      this.send(appt.doctor?.user?.email, 'New appointment booked — ShebaCare', this.layout('New appointment', `
        <p>A patient booked an appointment with you.</p>${lines}`)),
    ]);
    return results;
  }

  async appointmentStatusChanged(appt: any) {
    const lines = this.apptLines(appt);
    return Promise.all([
      this.send(appt.patient?.email, `Appointment ${String(appt.status).toLowerCase()} — ShebaCare`, this.layout('Appointment update', `
        <p>Your appointment status is now <b>${esc(appt.status)}</b>.</p>${lines}`)),
      this.send(appt.doctor?.user?.email, `Appointment ${String(appt.status).toLowerCase()} — ShebaCare`, this.layout('Appointment update', `
        <p>An appointment status is now <b>${esc(appt.status)}</b>.</p>${lines}`)),
    ]);
  }

  async paymentSuccess(appt: any) {
    const lines = this.apptLines(appt);
    return Promise.all([
      this.send(appt.patient?.email, 'Payment successful — ShebaCare', this.layout('Payment successful', `
        <p>We received your payment. Your appointment is confirmed for payment.</p>${lines}`)),
      this.send(appt.doctor?.user?.email, 'Appointment payment received — ShebaCare', this.layout('Payment received', `
        <p>A patient paid for an appointment with you.</p>${lines}`)),
    ]);
  }

  followupReminder(appt: any, kind: string) {
    const lines = this.apptLines(appt);
    const text =
      kind === 'unpaid'
        ? '<p>Your appointment payment is still pending. Please complete payment to confirm your slot.</p>'
        : kind === 'completed'
          ? '<p>Thank you for your visit. We hope you are feeling better. Book a follow-up anytime from ShebaCare.</p>'
          : '<p>Reminder: you have an appointment tomorrow. Please arrive 10 minutes early and bring previous reports if any.</p>';
    return this.send(appt.patient?.email, 'ShebaCare follow-up reminder', this.layout('Follow-up reminder', `${text}${lines}`));
  }

  newsletterWelcome(email: string) {
    return this.send(email, 'Subscribed to ShebaCare updates', this.layout('You are subscribed', `
      <p>Thanks for subscribing. We will email you health tips and ShebaCare offers.</p>`));
  }

  contactReceived(msg: any) {
    const jobs = [
      this.send(msg.email, 'We received your message — ShebaCare', this.layout('Message received', `
        <p>Hello ${esc(msg.name)}, thanks for contacting ShebaCare. We will reply soon.</p>
        <p><b>Your message:</b> ${esc(msg.message)}</p>`)),
    ];
    if (process.env.MAIL_ADMIN) {
      jobs.push(this.send(process.env.MAIL_ADMIN, `New contact message from ${msg.name}`, this.layout('New contact message', `
        <p><b>${esc(msg.name)}</b> (${esc(msg.email)}${msg.phone ? `, ${esc(msg.phone)}` : ''})</p>
        <p>${esc(msg.message)}</p>`)));
    }
    return Promise.all(jobs);
  }
}
