import { PrismaClient, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { printSummary, syncLocations } from './location-sync';
import { CATEGORIES, TRADE_UNITS } from './categories-data';

const prisma = new PrismaClient();

async function main() {
  const unitNames = TRADE_UNITS;
  const units: Record<string, string> = {};
  for (const name of unitNames) {
    const u = await prisma.tradeUnit.upsert({ where: { name }, update: {}, create: { name } });
    units[name] = u.id;
  }

  // report categories -> trade unit and severity (prisma/categories-data.ts;
  // an existing database is updated with npm run categories:update)
  for (const c of CATEGORIES) {
    await prisma.issueCategory.upsert({
      where: { name: c.name }, update: {},
      create: { name: c.name, defaultTradeUnitId: units[c.unit], severity: c.severity },
    });
  }

  // campus locations (prisma/locations-data.ts); retires the old sample ones
  printSummary(await syncLocations(prisma, { apply: true }), true);

  const hash = await bcrypt.hash('password123', 10);
  const users: { fullName: string; email: string; role: Role; userType?: string; unit?: string }[] = [
    { fullName: 'Test Student', email: 'student@test.com', role: 'REPORTER', userType: 'student' },
    { fullName: 'Test Faculty', email: 'faculty@test.com', role: 'REPORTER', userType: 'faculty' },
    { fullName: 'GSO Coordinator', email: 'coordinator@test.com', role: 'COORDINATOR' },
    { fullName: 'Campus Admin', email: 'admin@test.com', role: 'ADMIN' },
    { fullName: 'Plumber One', email: 'plumber@test.com', role: 'TECHNICIAN', unit: 'Plumbing' },
    { fullName: 'Plumber Two', email: 'plumber2@test.com', role: 'TECHNICIAN', unit: 'Plumbing' },
    { fullName: 'Electrician One', email: 'electrician@test.com', role: 'TECHNICIAN', unit: 'Electrical' },
    { fullName: 'Electrician Two', email: 'electrician2@test.com', role: 'TECHNICIAN', unit: 'Electrical' },
    { fullName: 'Mechanic One', email: 'mechanic@test.com', role: 'TECHNICIAN', unit: 'Mechanical' },
    { fullName: 'Painter One', email: 'painter@test.com', role: 'TECHNICIAN', unit: 'Painting' },
  ];
  for (const u of users) {
    await prisma.user.upsert({
      where: { email: u.email }, update: {},
      create: {
        fullName: u.fullName, email: u.email, passwordHash: hash,
        role: u.role, userType: u.userType,
        tradeUnitId: u.unit ? units[u.unit] : null,
      },
    });
  }
  console.log('Seed complete');
}

main().finally(() => prisma.$disconnect());