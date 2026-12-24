# Sheba — Doctor Appointment Booking (Backend)

## Problem
In Bangladesh, booking a doctor usually means phone calls, queues and uncertainty
about whether a slot is actually free. **Sheba** lets a patient browse doctors,
pick a date and time slot, pay online, and track the appointment — while the
doctor approves/completes visits and an admin manages users and payments.
The server enforces the key business rule: **the same doctor slot can never be
double-booked**.

## Live links
- Live server: https://shebacare-backend.onrender.com (health: https://shebacare-backend.onrender.com/health, Swagger: https://shebacare-backend.onrender.com/api/docs)
- Live client: https://shebacare-frontend.vercel.app
- Client repo: https://github.com/mahammadshariaralamsarker/shebacare-frontend

## Roles
| Role | Can do |
|---|---|
| `PATIENT` | Browse/search doctors, book a slot, pay via Stripe, cancel own appointment, see own history + dashboard stats |
| `DOCTOR` | Create/edit/delete own doctor profile, see own appointments, approve / complete / cancel them, see own earnings stats |
| `ADMIN` | Everything above, plus: view all users, change any user's role, block/unblock users, view all appointments and all payments, platform stats |

Ownership is checked on the server for every update/delete — a user can only
edit or delete their own data, even if they guess another record's id.

## Features
- Email/password auth (bcrypt hashed) + Google login (ID token verified on server)
- JWT issued on login; `JwtAuthGuard` verifies it on every private API
- `RolesGuard` + `@Roles('ADMIN')` blocks wrong-role access even with a valid token
- Blocked users are rejected at login and on every request (user re-loaded from DB)
- Doctor listing with **server-side** search, specialty filter, sort
  (`fee_asc` / `fee_desc` / `experience`) and pagination (`data` + `meta`)
- Full CRUD on two collections: doctor profiles and appointments
- Booking flow: `PENDING → PAID → APPROVED → COMPLETED`, or `CANCELLED`
- Stripe Checkout (sandbox), verified on the server before confirming;
  optional signed webhook so payment is recorded even if the browser closes
- Role-aware dashboard stats; admin stats with revenue and status breakdown
- Input validation with DTOs (`class-validator`) on every request

## Tech stack
- **NestJS (TypeScript)** on the Express adapter, **PostgreSQL + Prisma ORM**
- JWT (`jsonwebtoken`), `bcryptjs`, `class-validator`, Stripe, `google-auth-library`

### Why NestJS instead of plain Express?
The brief prefers Node.js with Express. NestJS **runs on Express underneath**
(`@nestjs/platform-express`), so the spirit of the brief is kept, while adding:
structured feature modules (`auth`, `doctors`, `appointments`, `payments`,
`admin`), dependency injection (one shared `PrismaService`), and guards —
`JwtAuthGuard` is the `verifyToken` middleware and `RolesGuard` is the
`verifyAdmin` middleware, expressed declaratively with `@Roles(...)`.
That structure scales better as features grow, and it matches my production
backend experience, so I can explain and maintain every part of it.

## Design decision: no-double-booking without a DB unique constraint
A `@@unique([doctorId, date, timeSlot])` constraint looks tempting, but it
would also block re-booking a slot whose previous appointment was **cancelled**
— the cancelled row still occupies the unique key. So the rule is enforced in
the service: before creating, we check for an existing appointment for the same
doctor + date + slot with `status != CANCELLED`, and return `409 Conflict` if
one exists. Cancelling therefore frees the slot for another patient.
(Trade-off: two truly simultaneous requests could race past the check; at
production scale I would add a partial unique index
`WHERE status != 'CANCELLED'` in PostgreSQL to close that race.)

Other decisions: fee is an `Int` (whole taka — no floating-point money);
appointment `date` is a `YYYY-MM-DD` string (a calendar day, no timezone
shifting); the Stripe amount is taken from the doctor's fee in our database,
never from the client.

## Where the token is stored (and why)
The frontend stores the JWT in **`localStorage`** and sends it as
`Authorization: Bearer <token>`. Trade-off, honestly: `localStorage` is simple
and works across the separate client/server deployments, but any XSS bug could
read the token. The safer production choice is an `httpOnly`, `Secure`,
`SameSite` cookie (JavaScript cannot read it), paired with CSRF protection.
For this project the token is short-lived (7 days), contains only
`id/email/role`, the server re-checks the user and blocked status on every
request, and all secrets (`JWT_SECRET`, Stripe and Google keys, `DATABASE_URL`)
live only in environment variables — never in code or in the repo.

## Test logins (after `npm run seed`)
| Role | Email | Password |
|---|---|---|
| Admin | `admin@sheba.test` | `Admin123!` |
| Doctor | `doctor@sheba.test` | `Doctor123!` |
| Patient | `patient@sheba.test` | `Patient123!` |

Seed also creates 5 more doctors (same `Doctor123!` password).

## How to run
```bash
npm install
cp .env.example .env        # fill DATABASE_URL, JWT_SECRET, keys
npx prisma migrate dev      # create tables (or: npx prisma db push)
npm run seed                # demo admin / doctor / patient + doctors
npm run dev                 # http://localhost:5000  (GET /health to check)
npm run build && npm start  # production build
```
Google login needs `GOOGLE_CLIENT_ID`; Stripe checkout needs a sandbox
`STRIPE_SECRET_KEY` (and `STRIPE_WEBHOOK_SECRET` for the webhook). Without
them those endpoints return a clear `501` instead of crashing.
If your Stripe sandbox rejects `bdt`, set `STRIPE_CURRENCY=usd`.

## Email on Render free (Gmail API — free, no new account)

Render free blocks outbound SMTP (25/465/587), so Gmail SMTP/App Password
cannot send from production. Instead the backend sends through the
**Gmail API over HTTPS** using your own Gmail account. Provider priority in
`src/mail/mail.service.ts`: Gmail API → Brevo → Resend → SMTP (local only).

One-time setup (~10 min, uses the same Google Cloud project as Google login):

1. [console.cloud.google.com](https://console.cloud.google.com) → select your
   project → **APIs & Services → Library** → search **Gmail API** → **Enable**.
2. **APIs & Services → OAuth consent screen**: User type **External**, app name
   `ShebaCare`, your email as support/developer contact → Save. Then click
   **Publish app** (important: in "Testing" mode refresh tokens expire after
   7 days; published = no expiry. "Unverified app" warning is fine for own use).
3. **APIs & Services → Credentials → Create credentials → OAuth client ID** →
   type **Web application**, name `ShebaCare Mail`, Authorized redirect URI:
   `https://developers.google.com/oauthplayground` → Create. Copy the
   **Client ID** and **Client secret**.
4. Open [OAuth 2.0 Playground](https://developers.google.com/oauthplayground):
   gear icon (top right) → tick **Use your own OAuth credentials** → paste
   Client ID + secret → close. In the left list find **Gmail API v1** → tick
   `https://www.googleapis.com/auth/gmail.send` → **Authorize APIs** → sign in
   with the Gmail that will send mail → allow (Advanced → Go to ShebaCare if
   warned). Then **Exchange authorization code for tokens** → copy the
   **Refresh token**.
5. Render → `shebacare-backend` → **Environment** → add:
   `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, and set
   `MAIL_FROM` to `ShebaCare <that-gmail-address>` → Save (auto-redeploy).
6. Test: register on the live site — OTP mail arrives from your Gmail.
   Render log shows `Mail sent via gmail to ...`.

Never commit these values or paste them in chat — only in Render Environment
(and local `.env` if testing locally). Gmail free quota is ~500 sends/day,
plenty for OTP/booking mail.

## API list
```
GET    /health
POST   /api/auth/register            { name, email, password, role? PATIENT|DOCTOR }
POST   /api/auth/login               { email, password }
POST   /api/auth/google              { idToken }  (or { credential })
GET    /api/auth/me                  [token]

GET    /api/doctors?search=&specialty=&sort=fee_asc|fee_desc|experience&page=&limit=
GET    /api/doctors/:id
POST   /api/doctors                  [DOCTOR own profile | ADMIN any]
PATCH  /api/doctors/:id              [owner | ADMIN]
DELETE /api/doctors/:id              [owner | ADMIN]

POST   /api/appointments             [PATIENT] { doctorId, date, timeSlot, reason }
GET    /api/appointments/my          [token] patient own / doctor own / admin all
GET    /api/appointments/:id         [owner | ADMIN]
PATCH  /api/appointments/:id/status  { status } role-checked transitions
DELETE /api/appointments/:id         [owner | ADMIN]

POST   /api/payments/checkout        [PATIENT] { appointmentId } -> { url, sessionId }
POST   /api/payments/verify          [PATIENT|ADMIN] { sessionId }
POST   /api/payments/webhook         [Stripe signature, no JWT]

GET    /api/dashboard/stats          [token] role-aware counts

GET    /api/admin/stats              [ADMIN]
GET    /api/admin/users              [ADMIN]
PATCH  /api/admin/users/:id/role     [ADMIN] { role }
PATCH  /api/admin/users/:id/block    [ADMIN] { isBlocked }
GET    /api/admin/payments           [ADMIN]
GET    /api/admin/appointments       [ADMIN]
```

## Upgrade: offers, notices, ledger, follow-ups, content

New features on top of the original booking flow:

- **Promo offers** — admin creates offers (`code`, `discountPercent` 1–90,
  optional expiry). Patients see active offers on the home page, can check a
  code before booking (`POST /api/offers/validate`), and pass `promoCode`
  when booking. The discount is computed **on the server** from the doctor's
  fee (`discount = round(fee × percent / 100)`, `amount = fee − discount`)
  and stored on the appointment, so Stripe checkout charges the discounted
  `amount`, never a client-sent number. An invalid/expired/inactive code
  returns `400` and no appointment is created.
- **Notices** — admin-managed announcements; the public endpoint returns
  active ones only.
- **Featured / approved doctors** — admin flags on each doctor profile.
  The public doctor list returns `isApproved = true` profiles only, with
  featured doctors first (then the requested sort).
- **Payment tracking** — paying sets `paidAt`, `paymentMethod: "stripe"` and
  freezes `amount` on the appointment. `GET /api/payments/my` gives each
  role its own payment history + totals (patient: own, doctor: own
  patients, admin: all).
- **Admin ledger** — `GET /api/admin/ledger` returns income summary
  (total / today / this month in Asia/Dhaka days, paid/unpaid counts,
  refunded and pending amounts), per-doctor earnings, and every appointment
  as a transaction row. Revenue counts the final payable `amount`
  (falling back to the doctor's fee on older rows) for paid appointments,
  excluding refunded ones. Refund state is admin-managed:
  `PATCH /api/admin/appointments/:id/refund` with
  `NONE | REQUESTED | REFUNDED` (this records the state; the actual money
  movement in Stripe is done from the Stripe dashboard).
- **Follow-ups** — `GET /api/admin/followups` returns tomorrow's upcoming
  appointments, unpaid appointments, and the 30 most recent completed ones,
  each with patient email/phone and doctor name. The backend emails OTP,
  booking, payment and follow-up mails automatically (see "Email on Render
  free" above); the admin frontend also offers a `mailto:` template.
- **Newsletter + contact** — public subscribe (idempotent by email) and
  contact-form endpoints; admin reads subscribers/messages and marks
  messages read.

### New API list
```
GET    /api/offers                        [public] active, unexpired offers
POST   /api/offers/validate               [public] { code } -> { valid, discountPercent, title, code } | 400
GET    /api/notices                       [public] active notices
POST   /api/newsletter                    [public] { email } (idempotent)
POST   /api/contact                       [public] { name, email, phone?, message }
POST   /api/appointments                  [PATIENT] ... + optional promoCode
GET    /api/payments/my                   [token] role-scoped history + summary

GET    /api/admin/ledger                  [ADMIN] summary + perDoctor + transactions
PATCH  /api/admin/appointments/:id/refund [ADMIN] { refundStatus: NONE|REQUESTED|REFUNDED }
GET    /api/admin/offers                  [ADMIN] all offers (incl. inactive/expired)
POST   /api/admin/offers                  [ADMIN] { title, description?, code, discountPercent, expiresAt?, isActive? }
PATCH  /api/admin/offers/:id              [ADMIN] partial update
DELETE /api/admin/offers/:id              [ADMIN]
GET    /api/admin/notices                 [ADMIN]
POST   /api/admin/notices                 [ADMIN] { title, body, isActive? }
PATCH  /api/admin/notices/:id             [ADMIN]
DELETE /api/admin/notices/:id             [ADMIN]
GET    /api/admin/doctors                 [ADMIN] profiles + user (incl. unapproved)
PATCH  /api/admin/doctors/:id             [ADMIN] { isFeatured?, isApproved? }  (:id = DoctorProfile id)
GET    /api/admin/followups               [ADMIN] { upcomingTomorrow, unpaid, completedFollowUp }
GET    /api/admin/newsletter              [ADMIN] subscribers
GET    /api/admin/contact-messages        [ADMIN]
PATCH  /api/admin/contact-messages/:id/read [ADMIN]
```

### Database update for this upgrade
All schema additions are optional/defaulted, so existing rows keep working:
```bash
npx prisma db push     # add new columns/tables (or: npx prisma migrate dev)
npx prisma generate    # refresh the Prisma client
npm run seed           # also seeds offers SHEBA20 / FIRST10 / HEALTH15 + notices (idempotent)
npm run build
```

## Upgrade: real email (SMTP) + OTP-verified registration

Real mail is sent with **nodemailer** (`src/mail/`, global `MailModule`).
Mail never breaks a flow: if SMTP is missing or sending fails, the error is
logged and booking/payment still succeed. OTP mail is the exception — if SMTP
is configured but the send fails, the request returns `502` so the user knows.

### Gmail App Password setup (do this once)
1. Turn on **2-Step Verification** for your Google account:
   https://myaccount.google.com/signinoptions/two-step-verification
2. Create an **App Password**: https://myaccount.google.com/apppasswords
   (name it e.g. `ShebaCare`). Google shows a 16-character code once.
3. Put it in backend `.env` (never commit `.env`, never share the code):
   ```
   SMTP_HOST="smtp.gmail.com"
   SMTP_PORT=587
   SMTP_USER="your@gmail.com"
   SMTP_PASS="<16-char app password, spaces removed>"
   MAIL_FROM="ShebaCare <your@gmail.com>"
   MAIL_ADMIN="your@gmail.com"   # optional: contact-form copies
   ```
   This is **not** your normal Gmail password — normal passwords do not work
   for SMTP. Run `npm install` once (adds `nodemailer`), restart the backend.
4. No SMTP set = dev mode: no real mail, OTP is printed in the server log and
   returned as `devOtp` in the API response **only when `NODE_ENV` is not
   `production`**, so local testing works. Never rely on that in production.

### OTP registration + password reset
- `POST /api/auth/register/request-otp { name, email, password, phone?, role? }`
  — validates, stores the pending registration (bcrypt password hash) in the
  new `OtpCode` table with a bcrypt hash of a 6-digit code, emails the code.
  Code expires in **10 minutes**, max **5** wrong attempts, resend allowed
  once per **60s**. No `User` row exists yet.
- `POST /api/auth/register/verify-otp { email, code }` — creates the user with
  `emailVerified: true`, sends a welcome mail, returns `{ token, user }`.
- `POST /api/auth/register/resend-otp { email, purpose?: REGISTER|RESET }`
- `POST /api/auth/forgot-password { email }` — always the same generic reply
  (emails cannot be probed); sends a RESET OTP if the account exists.
- `POST /api/auth/reset-password { email, code, newPassword }` — verifies OTP,
  sets the new password, marks `emailVerified: true`, mails a confirmation.
- `POST /api/auth/register` is **deprecated**: it now only starts the OTP flow
  (same as `register/request-otp`, no token). Seed/demo accounts are created
  by `npm run seed` with `emailVerified: true`; Google login also sets it.
- Login rejects unverified password accounts. Existing accounts created
  before this upgrade have `emailVerified = false` after `db push` — verify
  once via Forgot password, re-run `npm run seed` (demo accounts), or set it
  manually: `UPDATE "User" SET "emailVerified" = true;`

### Mail everywhere
- Welcome mail after OTP/Google registration; password-changed mail.
- Appointment booked → patient + doctor. Status change (approved/completed/
  cancelled/deleted) → patient + doctor.
- Payment success (real UNPAID → PAID transition only, idempotent) →
  patient + doctor.
- Admin follow-ups: `POST /api/admin/followups/send { kind?: upcoming|unpaid|completed|all }`
  [ADMIN] emails patients for real and returns `{ total, sent, devLogged, failed, mailConfigured }`.
  `GET /api/admin/followups` list endpoint is unchanged.
- Newsletter subscribe → welcome mail. Contact form → confirmation to sender
  (+ copy to `MAIL_ADMIN` if set).

### Database update for this upgrade
```bash
npm install            # nodemailer
npx prisma db push     # User.phone, User.emailVerified, new OtpCode table
npx prisma generate
npm run seed           # demo users emailVerified = true
npm run build
```
