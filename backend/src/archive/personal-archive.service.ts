// Personal archive on the phone: each reporter tidies their own My Reports and
// each technician their own History. It is separate from the GSO's archive
// (src/archive/archive.service.ts): archiving here hides nothing on the web,
// and the GSO archiving something does not hide it on phones.
//
// Only finished items can be archived:
//   reporter   a closed report (a linked duplicate: once its main report closed)
//   technician a job that was closed or merged away, or an offer they declined
//              or that was given to someone else
// Automatically: finished items are archived MOBILE_ARCHIVE_AFTER_DAYS days
// after they finished (default 7; 0 turns it off). Restoring one restarts
// that count.

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AssignmentStatus, Prisma, Status } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const DAY_MS = 86_400_000;

export function mobileArchiveAfterDays(): number {
  const raw = process.env.MOBILE_ARCHIVE_AFTER_DAYS?.trim();
  if (!raw) return 7;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 7;
}

/** Report filter for the reporter's own list or their archive. */
export function reporterArchivedWhere(archived: boolean): Prisma.ReportWhereInput {
  return archived ? { reporterArchivedAt: { not: null } } : { reporterArchivedAt: null };
}

/** Assignment filter for the technician's own History or their archive. */
export function techArchivedWhere(archived: boolean): Prisma.JobAssignmentWhereInput {
  return archived ? { techArchivedAt: { not: null } } : { techArchivedAt: null };
}

const FINISHED_JOB: Status[] = [Status.CLOSED, Status.CANCELLED];

@Injectable()
export class PersonalArchiveService {
  private readonly log = new Logger('PersonalArchive');

  constructor(private prisma: PrismaService) {}

  // ------------------------------------------------------------ reporter

  async setReport(reportId: string, userId: string, archive: boolean) {
    const r = await this.prisma.report.findUnique({
      where: { id: reportId },
      select: {
        id: true,
        reporterId: true,
        status: true,
        duplicateOf: { select: { status: true } },
      },
    });
    if (!r) throw new NotFoundException('Report not found');
    if (r.reporterId !== userId) throw new ForbiddenException('This is not your report');
    if (archive) {
      const finished =
        r.status === Status.CANCELLED || // the request was declined
        (r.status === Status.CLOSED && (!r.duplicateOf || r.duplicateOf.status === Status.CLOSED));
      if (!finished) {
        throw new BadRequestException('Only finished reports can be archived');
      }
    }
    const now = new Date();
    return this.prisma.report.update({
      where: { id: reportId },
      data: archive
        ? { reporterArchivedAt: now }
        : { reporterArchivedAt: null, reporterUnarchivedAt: now },
      select: { id: true, reporterArchivedAt: true, reporterUnarchivedAt: true },
    });
  }

  /** "Archive all": these reports, where each is theirs and finished; others are skipped. */
  async archiveReports(ids: string[], userId: string) {
    const res = await this.prisma.report.updateMany({
      where: {
        id: { in: ids },
        reporterId: userId,
        reporterArchivedAt: null,
        OR: [
          { status: Status.CANCELLED }, // declined
          { status: Status.CLOSED, duplicateOfId: null },
          { status: Status.CLOSED, duplicateOf: { status: Status.CLOSED } },
        ],
      },
      data: { reporterArchivedAt: new Date() },
    });
    return { archived: res.count };
  }

  // ------------------------------------------------------------ technician

  /** Archive or restore a job in the technician's History (all their offers for it). */
  async setJob(jobOrderId: string, userId: string, archive: boolean) {
    const job = await this.prisma.jobOrder.findUnique({
      where: { id: jobOrderId },
      select: { id: true, status: true, technicianId: true },
    });
    if (!job) throw new NotFoundException('Job order not found');
    const mine = await this.prisma.jobAssignment.count({
      where: { jobOrderId, technicianId: userId },
    });
    if (mine === 0) throw new ForbiddenException('This job was never offered to you');
    if (archive) {
      // finished for them: the job is done or merged away, or it is no longer theirs
      const finished = FINISHED_JOB.includes(job.status) || job.technicianId !== userId;
      if (!finished) throw new BadRequestException('Only finished jobs can be archived');
    }
    const now = new Date();
    await this.prisma.jobAssignment.updateMany({
      where: { jobOrderId, technicianId: userId },
      data: archive
        ? { techArchivedAt: now }
        : { techArchivedAt: null, techUnarchivedAt: now },
    });
    return { jobOrderId, myArchivedAt: archive ? now : null };
  }

  /** "Archive all": these jobs (all their offers for each), where finished for them. */
  async archiveJobs(jobOrderIds: string[], userId: string) {
    const res = await this.prisma.jobAssignment.updateMany({
      where: {
        jobOrderId: { in: jobOrderIds },
        technicianId: userId,
        techArchivedAt: null,
        OR: [
          // done or merged away
          { jobOrder: { status: { in: FINISHED_JOB } } },
          // no longer theirs (declined, or given to someone else)
          { jobOrder: { OR: [{ technicianId: null }, { technicianId: { not: userId } }] } },
        ],
      },
      data: { techArchivedAt: new Date() },
    });
    return { archived: res.count };
  }

  /** When the technician archived this job (null = in their History). */
  async myArchivedAt(jobOrderId: string, userId: string): Promise<Date | null> {
    const rows = await this.prisma.jobAssignment.findMany({
      where: { jobOrderId, technicianId: userId },
      select: { techArchivedAt: true },
    });
    if (rows.length === 0 || rows.some((r) => !r.techArchivedAt)) return null;
    return rows.reduce((max, r) => (r.techArchivedAt! > max ? r.techArchivedAt! : max), rows[0].techArchivedAt!);
  }

  // ------------------------------------------------------------ automatic

  async sweep(now = new Date()) {
    const days = mobileArchiveAfterDays();
    if (days === 0) return { reports: 0, jobs: 0 };
    const cutoff = new Date(now.getTime() - days * DAY_MS);

    // reports: closed (a linked duplicate once its main report closed), the
    // close counted on the main report for a duplicate; or declined
    const reports = await this.prisma.$executeRaw`
      UPDATE "Report" r SET "reporterArchivedAt" = ${now}
      WHERE r."reporterArchivedAt" IS NULL
        AND (r."reporterUnarchivedAt" IS NULL OR r."reporterUnarchivedAt" < ${cutoff})
        AND (
          (r.status = 'CLOSED'
            AND (r."duplicateOfId" IS NULL OR EXISTS (
                  SELECT 1 FROM "Report" m WHERE m.id = r."duplicateOfId" AND m.status = 'CLOSED'))
            AND (SELECT max(l."createdAt") FROM "StatusLog" l
                  WHERE l."reportId" = COALESCE(r."duplicateOfId", r.id)
                    AND l."newStatus" = 'CLOSED') < ${cutoff})
          OR
          (r.status = 'CANCELLED'
            AND (SELECT max(l."createdAt") FROM "StatusLog" l
                  WHERE l."reportId" = r.id AND l."newStatus" = 'CANCELLED') < ${cutoff})
        )`;

    // jobs: declined or withdrawn offers, and accepted jobs that were closed
    // or merged away
    const jobs = await this.prisma.$executeRaw`
      UPDATE "JobAssignment" a SET "techArchivedAt" = ${now}
      WHERE a."techArchivedAt" IS NULL
        AND (a."techUnarchivedAt" IS NULL OR a."techUnarchivedAt" < ${cutoff})
        AND (
          (a.status IN (${AssignmentStatus.DECLINED}::"AssignmentStatus", ${AssignmentStatus.CANCELLED}::"AssignmentStatus")
            AND COALESCE(a."respondedAt", a."assignedAt") < ${cutoff})
          OR (a.status = ${AssignmentStatus.ACCEPTED}::"AssignmentStatus" AND EXISTS (
            SELECT 1 FROM "JobOrder" j WHERE j.id = a."jobOrderId" AND (
              (j.status = 'CLOSED' AND (SELECT max(l."createdAt") FROM "StatusLog" l
                  WHERE l."reportId" = j."reportId" AND l."newStatus" = 'CLOSED') < ${cutoff})
              OR (j.status = 'CANCELLED' AND COALESCE(j."cancelledAt", j."createdAt") < ${cutoff}))))
        )`;

    if (reports || jobs) {
      this.log.log(`Archived on phones automatically: ${reports} report(s), ${jobs} job offer(s)`);
    }
    return { reports, jobs };
  }
}
