// Seed demo accounts + doctors. Run: npm run seed
// Safe to re-run: users are upserted by email, profiles by userId.
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function upsertUser(name, email, password, role) {
  const passwordHash = await bcrypt.hash(password, 10);
  return prisma.user.upsert({
    where: { email },
    update: { name, role, passwordHash, isBlocked: false, emailVerified: true },
    create: { name, email, role, passwordHash, emailVerified: true },
  });
}

const doctors = [
  { name: 'Dr. Ayesha Rahman', email: 'doctor@sheba.test', specialty: 'Cardiology', fee: 1000, experience: 10, location: 'Square Hospital, Dhaka', availableDays: 'Sat, Sun, Mon, Wed', bio: 'Heart specialist focusing on preventive cardiology and hypertension care.' },
  { name: 'Dr. Tanvir Hasan', email: 'tanvir@sheba.test', specialty: 'Dermatology', fee: 700, experience: 6, location: 'Popular Diagnostic, Dhanmondi', availableDays: 'Sun, Tue, Thu', bio: 'Skin, hair and allergy treatment with a patient-first approach.' },
  { name: 'Dr. Farhana Islam', email: 'farhana@sheba.test', specialty: 'Pediatrics', fee: 600, experience: 8, location: 'Ibn Sina Hospital, Dhaka', availableDays: 'Sat, Mon, Tue, Thu', bio: 'Child health, vaccination and newborn care specialist.' },
  { name: 'Dr. Mahmudul Karim', email: 'mahmudul@sheba.test', specialty: 'Orthopedics', fee: 900, experience: 12, location: 'United Hospital, Gulshan', availableDays: 'Sun, Wed, Thu', bio: 'Bone, joint and sports injury treatment and rehabilitation.' },
  { name: 'Dr. Nusrat Jahan', email: 'nusrat@sheba.test', specialty: 'Gynecology', fee: 800, experience: 9, location: 'Labaid Hospital, Dhanmondi', availableDays: 'Sat, Sun, Tue, Wed', bio: 'Women health, pregnancy care and regular checkups.' },
  { name: 'Dr. Ariful Chowdhury', email: 'ariful@sheba.test', specialty: 'Neurology', fee: 1200, experience: 14, location: 'Evercare Hospital, Dhaka', availableDays: 'Mon, Wed, Thu', bio: 'Brain, nerve and migraine disorders diagnosis and treatment.' },
];

async function main() {
  await upsertUser('Admin', 'admin@sheba.test', 'Admin123!', 'ADMIN');
  await upsertUser('Demo Patient', 'patient@sheba.test', 'Patient123!', 'PATIENT');

  for (const d of doctors) {
    const user = await upsertUser(d.name, d.email, 'Doctor123!', 'DOCTOR');
    const { name, email, ...profile } = d;
    await prisma.doctorProfile.upsert({
      where: { userId: user.id },
      update: profile,
      create: { userId: user.id, ...profile },
    });
  }
  // Promo offers (upserted by code, so re-running never duplicates them).
  const offers = [
    { code: 'SHEBA20', title: '20% off your first booking', description: 'Use SHEBA20 at booking and get 20% off the consultation fee.', discountPercent: 20 },
    { code: 'FIRST10', title: '10% welcome discount', description: 'New here? Use FIRST10 for 10% off any doctor visit.', discountPercent: 10 },
    { code: 'HEALTH15', title: '15% health-check offer', description: 'Use HEALTH15 for 15% off your consultation fee.', discountPercent: 15 },
  ];
  for (const o of offers) {
    const data = { ...o, isActive: true, expiresAt: new Date('2027-12-31T23:59:59.000Z') };
    await prisma.offer.upsert({ where: { code: o.code }, update: data, create: data });
  }

  // Notices (created once by title; admin edits are not overwritten).
  const notices = [
    { title: 'Welcome to ShebaCare', body: 'Book a doctor appointment online, pay securely with card, and track your visit from your dashboard.' },
    { title: 'Promo codes are live', body: 'Try SHEBA20 for 20% off your consultation fee. Enter the code while booking.' },
    { title: 'Please arrive 10 minutes early', body: 'Reach the chamber 10 minutes before your slot and bring your previous reports if you have any.' },
  ];
  for (const n of notices) {
    const existing = await prisma.notice.findFirst({ where: { title: n.title } });
    if (!existing) await prisma.notice.create({ data: { ...n, isActive: true } });
  }

  console.log('Seed done: admin@sheba.test / doctor@sheba.test / patient@sheba.test + offers SHEBA20/FIRST10/HEALTH15 + notices');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
