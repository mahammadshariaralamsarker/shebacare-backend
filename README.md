# Sheba — Doctor Appointment Booking (Backend)

## Problem
In Bangladesh, booking a doctor usually means phone calls, queues and uncertainty
about whether a slot is actually free. **Sheba** lets a patient browse doctors,
pick a date and time slot, pay online, and track the appointment — while the
doctor approves/completes visits and an admin manages users and payments.
The server enforces the key business rule: **the same doctor slot can never be
double-booked**.

## Live links
- Live server: _placeholder — add deployed URL here_
- Live client: _placeholder — add deployed URL here_
- Client repo: _placeholder_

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
