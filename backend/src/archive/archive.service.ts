// Archive: finished reports leave the everyday lists (job orders, forms, the
// reporter's and technician's lists) so they do not pile up. Archived reports
// are only hidden: they keep counting in analytics and can be opened and
// restored at any time.
//
// What can be archived: a CLOSED report (verified, or closed as a linked
// duplicate). A linked duplicate goes with its main report, so its reporter
// keeps seeing it while the repair is still going; archiving or restoring a
// main report does the same to its linked copies.
//
// Automatically: closed reports are archived ARCHIVE_AFTER_DAYS days after
// closing (default 14; 0 turns it off). Restoring one restarts that count.
//
// Job Order Forms have their own archive: an accepted form is done with once
// the job order exists, so it leaves the Forms list FORM_ARCHIVE_AFTER_DAYS
// days after acceptance (default 7; 0 turns it off), or by hand. Archiving or
// restoring a report does the same to its form.

import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { FormStatus, Prisma, Status } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PersonalArchiveService, mobileArchiveAfterDays } from './personal-archive.service';

const DAY_MS = 86_400_000;
const SWEEP_EVERY_MS = 60 * 60 * 1000; // hourly

export function archiveAfterDays(): number {
  const raw = process.env.ARCHIVE_AFTER_DAYS?.trim();
  if (!raw) return 14;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 14;
}

export function formArchiveAfterDays(): number {
  const raw = process.env.FORM_ARCHIVE_AFTER_DAYS?.trim();
  if (!raw) return 7;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 7;
}

/** Prisma filter for lists: archived reports only, or none of them. */
export function archivedWhere(archived: boolean): Prisma.ReportWhereInput {
  return archived ? { archivedAt: { not: null } } : { archivedAt: null };
}

@Injectable()
export class ArchiveService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Archive');
  private timer: NodeJS.Timeout | null = null;
  private startTimer: NodeJS.Timeout | null = null;

  constructor(
    private prisma: PrismaService,
    private personal?: PersonalArchiveService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    if (archiveAfterDays() === 0 && formArchiveAfterDays() === 0 && mobileArchiveAfterDays() === 0) return;
    // shortly after start (a sleeping free server wakes up here), then hourly
    const run = () => {
      void this.sweep().catch((e) => this.log.warn(`Automatic archive failed: ${e}`));
      void this.sweepForms().catch((e) => this.log.warn(`Automatic form archive failed: ${e}`));
      void this.personal?.sweep().catch((e) => this.log.warn(`Automatic phone archive failed: ${e}`));
    };
    this.startTimer = setTimeout(run, 30_000);
    this.timer = setInterval(run, SWEEP_EVERY_MS);
    this.startTimer.unref?.();
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.startTimer) clearTimeout(this.startTimer);
    if (this.timer) clearInterval(this.timer);
  }

  async info() {
    const [closedWaiting, archived, formsWaiting, formsArchived] = await Promise.all([
      this.prisma.report.count({
        where: { status: Status.CLOSED, archivedAt: null, duplicateOfId: null },
      }),
      this.prisma.report.count({ where: { archivedAt: { not: null } } }),
      this.prisma.jobOrderForm.count({
        where: { status: FormStatus.APPROVED, archivedAt: null },
      }),
      this.prisma.jobOrderForm.count({ where: { archivedAt: { not: null } } }),
    ]);
    return {
      autoAfterDays: archiveAfterDays(),
      closedWaiting,
      archived,
      formAutoAfterDays: formArchiveAfterDays(),
      formsWaiting,
      formsArchived,
    };
  }

  // the forms of these reports follow them into (or out of) the archive
  private archiveFormsOf(reportIds: string[], at: Date, userId: string | null) {
    return this.prisma.jobOrderForm.updateMany({
      where: { reportId: { in: reportIds }, archivedAt: null },
      data: { archivedAt: at, archivedById: userId },
    });
  }

  // ---------------------------------------------------------------- forms

  /** Archive one accepted form. */
  async archiveForm(id: string, userId: string) {
    const f = await this.prisma.jobOrderForm.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!f) throw new NotFoundException('Job Order Form not found');
    if (f.status !== FormStatus.APPROVED) {
      throw new BadRequestException('Only accepted forms can be archived');
    }
    await this.prisma.jobOrderForm.updateMany({
      where: { id, archivedAt: null },
      data: { archivedAt: new Date(), archivedById: userId },
    });
    return this.formState(id);
  }

  /** Bring a form back to the Forms list. */
  async restoreForm(id: string) {
    const f = await this.prisma.jobOrderForm.findUnique({ where: { id }, select: { id: true } });
    if (!f) throw new NotFoundException('Job Order Form not found');
    await this.prisma.jobOrderForm.updateMany({
      where: { id, archivedAt: { not: null } },
      data: { archivedAt: null, archivedById: null, unarchivedAt: new Date() },
    });
    return this.formState(id);
  }

  /** Archive every accepted form now (the "Archive all accepted" button). */
  async archiveAllAccepted(userId: string) {
    const res = await this.prisma.jobOrderForm.updateMany({
      where: { status: FormStatus.APPROVED, archivedAt: null },
      data: { archivedAt: new Date(), archivedById: userId },
    });
    return { archived: res.count };
  }

  /** Automatic: accepted forms older than the limit (not restored within it). */
  async sweepForms(now = new Date()) {
    const days = formArchiveAfterDays();
    if (days === 0) return { archived: 0 };
    const cutoff = new Date(now.getTime() - days * DAY_MS);
    const res = await this.prisma.jobOrderForm.updateMany({
      where: {
        status: FormStatus.APPROVED,
        archivedAt: null,
        decidedAt: { lt: cutoff },
        OR: [{ unarchivedAt: null }, { unarchivedAt: { lt: cutoff } }],
      },
      data: { archivedAt: now, archivedById: null },
    });
    if (res.count) this.log.log(`Archived ${res.count} accepted form(s) automatically`);
    return { archived: res.count };
  }

  private formState(id: string) {
    return this.prisma.jobOrderForm.findUnique({
      where: { id },
      select: {
        id: true,
        archivedAt: true,
        unarchivedAt: true,
        archivedBy: { select: { id: true, fullName: true } },
      },
    });
  }

  // ---------------------------------------------------------------- reports

  /** Archive one closed report (and its linked duplicates). */
  async archive(id: string, userId: string) {
    const r = await this.prisma.report.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        archivedAt: true,
        duplicateOf: { select: { status: true } },
      },
    });
    if (!r) throw new NotFoundException('Report not found');
    if (r.status !== Status.CLOSED) {
      throw new BadRequestException('Only closed reports can be archived');
    }
    if (r.duplicateOf && r.duplicateOf.status !== Status.CLOSED) {
      throw new BadRequestException(
        'This report follows an earlier report that is still open; it is archived with that one',
      );
    }
    const now = new Date();
    await this.prisma.report.updateMany({
      where: { OR: [{ id }, { duplicateOfId: id }], archivedAt: null },
      data: { archivedAt: now, archivedById: userId },
    });
    const group = await this.prisma.report.findMany({
      where: { OR: [{ id }, { duplicateOfId: id }] },
      select: { id: true },
    });
    await this.archiveFormsOf(group.map((g) => g.id), now, userId);
    return this.state(id);
  }

  /** Bring a report (and its linked duplicates) back to the lists. */
  async restore(id: string) {
    const r = await this.prisma.report.findUnique({ where: { id }, select: { id: true } });
    if (!r) throw new NotFoundException('Report not found');
    const now = new Date();
    await this.prisma.report.updateMany({
      where: { OR: [{ id }, { duplicateOfId: id }], archivedAt: { not: null } },
      data: { archivedAt: null, archivedById: null, unarchivedAt: now },
    });
    // their forms come back too (and wait their own days again)
    await this.prisma.jobOrderForm.updateMany({
      where: { report: { OR: [{ id }, { duplicateOfId: id }] }, archivedAt: { not: null } },
      data: { archivedAt: null, archivedById: null, unarchivedAt: now },
    });
    return this.state(id);
  }

  /** Archive every closed report now (the "Archive all closed" button). */
  async archiveAllClosed(userId: string) {
    const mains = await this.prisma.report.findMany({
      where: { status: Status.CLOSED, archivedAt: null, duplicateOfId: null },
      select: { id: true },
    });
    const ids = mains.map((m) => m.id);
    if (ids.length === 0) return { archived: 0 };
    const now = new Date();
    const res = await this.prisma.report.updateMany({
      where: {
        archivedAt: null,
        OR: [{ id: { in: ids } }, { duplicateOfId: { in: ids } }],
      },
      data: { archivedAt: now, archivedById: userId },
    });
    await this.prisma.jobOrderForm.updateMany({
      where: { archivedAt: null, report: { OR: [{ id: { in: ids } }, { duplicateOfId: { in: ids } }] } },
      data: { archivedAt: now, archivedById: userId },
    });
    return { archived: res.count };
  }

  /**
   * Automatic archive: closed reports whose last close is older than the
   * limit (and not restored within it), with their linked duplicates.
   */
  async sweep(now = new Date()) {
    const days = archiveAfterDays();
    if (days === 0) return { archived: 0 };
    const cutoff = new Date(now.getTime() - days * DAY_MS);
    const due = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT r.id FROM "Report" r
      WHERE r.status = 'CLOSED' AND r."archivedAt" IS NULL AND r."duplicateOfId" IS NULL
        AND (r."unarchivedAt" IS NULL OR r."unarchivedAt" < ${cutoff})
        AND (SELECT max(l."createdAt") FROM "StatusLog" l
              WHERE l."reportId" = r.id AND l."newStatus" = 'CLOSED') < ${cutoff}`;
    const ids = due.map((d) => d.id);
    if (ids.length === 0) return { archived: 0 };
    const res = await this.prisma.report.updateMany({
      where: {
        archivedAt: null,
        OR: [{ id: { in: ids } }, { duplicateOfId: { in: ids } }],
      },
      data: { archivedAt: now, archivedById: null },
    });
    await this.prisma.jobOrderForm.updateMany({
      where: { archivedAt: null, report: { OR: [{ id: { in: ids } }, { duplicateOfId: { in: ids } }] } },
      data: { archivedAt: now, archivedById: null },
    });
    if (res.count) this.log.log(`Archived ${res.count} closed report(s) automatically`);
    return { archived: res.count };
  }

  private state(id: string) {
    return this.prisma.report.findUnique({
      where: { id },
      select: {
        id: true,
        archivedAt: true,
        unarchivedAt: true,
        archivedBy: { select: { id: true, fullName: true } },
      },
    });
  }
}
