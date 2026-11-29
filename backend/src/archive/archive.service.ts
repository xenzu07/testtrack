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

import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma, Status } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const DAY_MS = 86_400_000;
const SWEEP_EVERY_MS = 60 * 60 * 1000; // hourly

export function archiveAfterDays(): number {
  const raw = process.env.ARCHIVE_AFTER_DAYS?.trim();
  if (!raw) return 14;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 14;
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

  constructor(private prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || archiveAfterDays() === 0) return;
    // shortly after start (a sleeping free server wakes up here), then hourly
    const run = () =>
      void this.sweep().catch((e) => this.log.warn(`Automatic archive failed: ${e}`));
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
    const [closedWaiting, archived] = await Promise.all([
      this.prisma.report.count({
        where: { status: Status.CLOSED, archivedAt: null, duplicateOfId: null },
      }),
      this.prisma.report.count({ where: { archivedAt: { not: null } } }),
    ]);
    return { autoAfterDays: archiveAfterDays(), closedWaiting, archived };
  }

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
    return this.state(id);
  }

  /** Bring a report (and its linked duplicates) back to the lists. */
  async restore(id: string) {
    const r = await this.prisma.report.findUnique({ where: { id }, select: { id: true } });
    if (!r) throw new NotFoundException('Report not found');
    await this.prisma.report.updateMany({
      where: { OR: [{ id }, { duplicateOfId: id }], archivedAt: { not: null } },
      data: { archivedAt: null, archivedById: null, unarchivedAt: new Date() },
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
    const res = await this.prisma.report.updateMany({
      where: {
        archivedAt: null,
        OR: [{ id: { in: ids } }, { duplicateOfId: { in: ids } }],
      },
      data: { archivedAt: new Date(), archivedById: userId },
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
