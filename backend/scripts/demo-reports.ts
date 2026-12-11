// Adds 7 sample reports for demos, one or two at each priority level:
//   P1 Critical x2, P2 High x2, P3 Medium x2, P4 Low x1.
// The priority is not typed in: each report's category and impact answers
// were chosen so the real scoring code (src/priority) gives that level, and
// the script checks it before writing anything.
//
//   npm run reports:demo -- --dry-run   # show what would be added
//   npm run reports:demo                # add them
//   npm run reports:demo -- --remove    # take them away again
//
// The reports are filed by two demo reporters (demo.student@facilitrack.local,
// demo.faculty@facilitrack.local) that cannot sign in (random password), so the
// real test accounts keep their monthly report allowance for a live demo.
// They arrive as SUBMITTED, without a photo, ready for the coordinator to
// triage on the dashboard; no one is notified.
//
// Safe to re-run: a sample whose room already has an ongoing report of the
// same kind is skipped (the "one report per problem" rule). --remove deletes
// only the demo reporters' reports that have no Job Order Form or job order
// yet; anything further along is listed and kept.
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { Status } from '@prisma/client';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { PriorityService } from '../src/priority/priority.service';
import {
  PEOPLE_LABEL,
  PriorityLevel,
  URGENCY_FOR_LEVEL,
  scorePriority,
} from '../src/priority/priority-scoring';
import { CATEGORIES } from '../src/reports/category-catalog';
import { allowedCategoryNames } from '../src/reports/location-categories';

interface Sample {
  expect: PriorityLevel;
  reporter: 'student' | 'faculty';
  building: string;
  floor: string;
  room: string;
  category: string;
  description: string;
  affectedPeople: 0 | 1 | 2 | 3; // just me, 2-10, 11-50, more than 50
  safetyHazard: boolean;
  blocksUse: boolean;
  hoursAgo: number;
}

const SAMPLES: Sample[] = [
  {
    expect: 'P1', // 30 + 30 + 0 + 10 = 70
    reporter: 'student',
    building: 'New Building', floor: '2nd Floor', room: 'A-201',
    category: 'Electrical (Lights, Outlets, Wiring)',
    description:
      'The wall outlet beside the teacher\'s table sparks and smells burnt when anything is plugged in. The cover is cracked and wires are visible.',
    affectedPeople: 2, safetyHazard: true, blocksUse: false, hoursAgo: 1,
  },
  {
    expect: 'P1', // 22 + 30 + 20 + 10 = 82
    reporter: 'faculty',
    building: 'HM Building', floor: '3rd Floor', room: 'HM 301',
    category: 'Walls, Ceilings & Floors',
    description:
      'Two ceiling boards above the middle rows are sagging and water-stained after last night\'s rain. Pieces have already fallen on the chairs. We moved the class out.',
    affectedPeople: 2, safetyHazard: true, blocksUse: true, hoursAgo: 3,
  },
  {
    expect: 'P2', // 22 + 0 + 20 + 20 = 62
    reporter: 'student',
    building: 'Old Building', floor: '1st Floor', room: 'Male CR',
    category: 'Plumbing (Leaks, Toilets, Drains)',
    description:
      'All three toilets are clogged and the floor drain is backing up. The CR is closed, and students are lining up at the other buildings.',
    affectedPeople: 3, safetyHazard: false, blocksUse: true, hoursAgo: 5,
  },
  {
    expect: 'P2', // 22 + 30 + 0 + 0 = 52 (a safety hazard is never below P2)
    reporter: 'faculty',
    building: 'Gymnasium (Back)', floor: '1st Floor', room: 'Stage',
    category: 'Gates, Railings & Metal Works',
    description:
      'The metal railing on the left stage stairs is loose at the bottom bolt and moves when you lean on it. Someone could fall off the side.',
    affectedPeople: 0, safetyHazard: true, blocksUse: false, hoursAgo: 8,
  },
  {
    expect: 'P3', // 14 + 0 + 20 + 10 = 44
    reporter: 'faculty',
    building: 'Madam Lao Lai Wing (Smart Rooms)', floor: '1st Floor', room: 'New Room 1',
    category: 'Appliances (Aircons, Fans)',
    description:
      'Both aircons turn on but blow warm air, and the windows do not open. The room is too hot for afternoon classes, so we are using another room for now.',
    affectedPeople: 2, safetyHazard: false, blocksUse: true, hoursAgo: 20,
  },
  {
    expect: 'P3', // 22 + 0 + 0 + 10 = 32
    reporter: 'student',
    building: 'HM Building', floor: '1st Floor', room: 'Female CR',
    category: 'No Water Supply',
    description:
      'No water from the sinks since this morning. The toilets still flush from the tank, but no one can wash their hands.',
    affectedPeople: 2, safetyHazard: false, blocksUse: false, hoursAgo: 26,
  },
  {
    expect: 'P4', // 14 + 0 + 0 + 5 = 19
    reporter: 'student',
    building: 'Old Building', floor: '2nd Floor (Back)', room: 'CL1',
    category: 'Doors, Windows & Furniture',
    description:
      'Three armchairs in the back row have broken writing boards. They can still be sat on, but they need to be fixed or replaced.',
    affectedPeople: 1, safetyHazard: false, blocksUse: false, hoursAgo: 48,
  },
];

const REPORTERS = {
  student: {
    email: 'demo.student@facilitrack.local',
    fullName: 'Demo Student',
    userType: 'student',
    department: 'College of Computer Studies, BSIT 3-1',
  },
  faculty: {
    email: 'demo.faculty@facilitrack.local',
    fullName: 'Demo Faculty',
    userType: 'faculty',
    department: 'Department of Arts and Sciences',
  },
} as const;

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule],
  providers: [PriorityService],
})
class DemoModule {}

const severityOf = (name: string) => CATEGORIES.find((c) => c.name === name)?.severity;

// Checks every sample against the code before touching the database.
function checkSamples() {
  const problems: string[] = [];
  for (const s of SAMPLES) {
    const severity = severityOf(s.category);
    if (severity === undefined) {
      problems.push(`${s.room}: unknown category "${s.category}"`);
      continue;
    }
    const allowed = allowedCategoryNames(s);
    if (allowed && !allowed.includes(s.category)) {
      problems.push(`${s.room}: "${s.category}" is not allowed in this room`);
    }
    const got = scorePriority({
      categorySeverity: severity,
      affectedPeople: s.affectedPeople,
      safetyHazard: s.safetyHazard,
      blocksUse: s.blocksUse,
    });
    if (got.level !== s.expect) {
      problems.push(`${s.room}: scores ${got.level} (${got.score}), expected ${s.expect}`);
    }
  }
  if (problems.length) {
    throw new Error(
      'The samples no longer match the code (were categories, rooms or the priority weights changed?):\n  ' +
        problems.join('\n  '),
    );
  }
}

async function remove(prisma: PrismaService) {
  const reports = await prisma.report.findMany({
    where: { reporter: { email: { in: Object.values(REPORTERS).map((r) => r.email) } } },
    select: {
      id: true,
      status: true,
      jobOrder: { select: { id: true } },
      jobOrderForm: { select: { id: true } },
      location: { select: { room: true } },
    },
  });
  let removed = 0;
  for (const r of reports) {
    if (r.jobOrder || r.jobOrderForm) {
      console.log(`  kept    ${r.location.room} (${r.status}: already has a Job Order Form or job order)`);
      continue;
    }
    await prisma.$transaction([
      prisma.statusLog.deleteMany({ where: { reportId: r.id } }),
      prisma.reportPhoto.deleteMany({ where: { reportId: r.id } }),
      prisma.feedback.deleteMany({ where: { reportId: r.id } }),
      prisma.report.updateMany({ where: { duplicateOfId: r.id }, data: { duplicateOfId: null } }),
      prisma.report.delete({ where: { id: r.id } }),
    ]);
    console.log(`  removed ${r.location.room}`);
    removed++;
  }
  console.log(`Done. ${removed} demo report(s) removed.`);
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  checkSamples();

  const app = await NestFactory.createApplicationContext(DemoModule, {
    logger: ['error', 'warn'],
  });
  const prisma = app.get(PrismaService);
  const priority = app.get(PriorityService);

  try {
    if (process.argv.includes('--remove')) return await remove(prisma);

    console.log(`${SAMPLES.length} sample report(s)${dryRun ? ' (dry run: nothing will change)' : ''}`);

    const reporterIds: Partial<Record<Sample['reporter'], string>> = {};
    const reporterId = async (key: Sample['reporter']) => {
      if (reporterIds[key]) return reporterIds[key];
      const r = REPORTERS[key];
      const user = await prisma.user.upsert({
        where: { email: r.email },
        update: {},
        create: {
          fullName: r.fullName,
          email: r.email,
          role: 'REPORTER',
          userType: r.userType,
          department: r.department,
          contactNumber: '0917 000 0000',
          // nobody knows this password: the account only owns the samples
          passwordHash: await bcrypt.hash(randomBytes(32).toString('hex'), 10),
        },
      });
      return (reporterIds[key] = user.id);
    };

    let added = 0;
    for (const s of SAMPLES) {
      const label = `${s.expect}  ${s.building} / ${s.room}: ${s.category}`;
      const [location, category] = await Promise.all([
        prisma.location.findUnique({
          where: { building_floor_room: { building: s.building, floor: s.floor, room: s.room } },
        }),
        prisma.issueCategory.findUnique({ where: { name: s.category } }),
      ]);
      if (!location || !location.isActive || !category) {
        console.log(`  skip  ${label} (${!category ? 'category' : 'room'} not in the database: run the seed first)`);
        continue;
      }
      const ongoing = await prisma.report.findFirst({
        where: {
          locationId: location.id,
          categoryId: category.id,
          status: { notIn: [Status.CLOSED, Status.CANCELLED] },
        },
        select: { id: true },
      });
      if (ongoing) {
        console.log(`  skip  ${label} (an ongoing report of this kind is already open there)`);
        continue;
      }
      if (dryRun) {
        console.log(`  add   ${label} (${PEOPLE_LABEL[s.affectedPeople]})`);
        continue;
      }

      const userId = await reporterId(s.reporter);
      const createdAt = new Date(Date.now() - s.hoursAgo * 3600_000);
      const report = await prisma.$transaction(async (tx) => {
        const created = await tx.report.create({
          data: {
            reporterId: userId,
            locationId: location.id,
            categoryId: category.id,
            proposedTradeUnitId: category.defaultTradeUnitId,
            description: s.description,
            urgency: URGENCY_FOR_LEVEL[s.expect],
            priority: s.expect,
            autoPriority: s.expect,
            affectedPeople: s.affectedPeople,
            safetyHazard: s.safetyHazard,
            blocksUse: s.blocksUse,
            createdAt,
          },
        });
        await tx.statusLog.create({
          data: {
            reportId: created.id,
            newStatus: Status.SUBMITTED,
            remarks: 'Report submitted',
            changedById: userId,
            createdAt,
          },
        });
        // score, factors and review flags, exactly as for a real report
        return priority.recalculate(created.id, tx);
      });
      console.log(`  added ${label} (score ${report.priorityScore})`);
      added++;
    }

    if (!dryRun) console.log(`Done. ${added} report(s) added.`);
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
