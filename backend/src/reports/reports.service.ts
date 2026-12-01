import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ConflictException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Prisma, Role, Status, Urgency } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { reporterArchivedWhere } from '../archive/personal-archive.service';
import { arrangeCategories } from './category-catalog';
import { allowedCategoryNames } from './location-categories';
import { PhotoStorageService } from '../storage/photo-storage.service';
import { CreateReportDto } from './dto/create-report.dto';
import { ListReportsDto } from './dto/list-reports.dto';
import { RouteReportDto } from './dto/route-report.dto';
import { EventsGateway } from '../events/events.gateway';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateFeedbackDto } from './dto/create-feedback.dto';
import { PriorityService } from '../priority/priority.service';
import { URGENCY_FOR_LEVEL, scorePriority } from '../priority/priority-scoring';
import { P, can } from '../auth/permissions';
import { ReportAllowance, allowance, monthWindow, reportsPerMonth } from './report-limit';

// Internal triage data that reporters do not see. They do see the resulting
// level as "urgency" (Low / Medium / High / Critical, set by the system) and
// their own impact answers. Removed from every reporter response.
const INTERNAL_FIELDS = [
  'priorityScore',
  'autoPriority',
  'priority',
  'priorityLocked',
  'priorityFactors',
  'reviewFlags',
  'needsReview',
  'reviewedAt',
  'reviewedById',
  // the GSO's archive stays with the staff (reporters have their own:
  // reporterArchivedAt)
  'archivedAt',
  'unarchivedAt',
  'archivedById',
  'archivedBy',
] as const;

export function forReporter<T extends object | null>(report: T): T {
  if (!report) return report;
  const copy = { ...report } as Record<string, unknown>;
  for (const f of INTERNAL_FIELDS) delete copy[f];
  return copy as T;
}

const reportInclude = {
  category: true,
  location: true,
  proposedTradeUnit: true,
  photos: true,
  reporter: { select: { id: true, fullName: true, userType: true } },
  // who archived it (removed for reporters in forReporter)
  archivedBy: { select: { id: true, fullName: true } },
  // the assigned technician's name lets reporters see who is handling it
  jobOrder: {
    include: { technician: { select: { id: true, fullName: true } } },
  },
  // the reporter's signed Job Order Form, if any (summary only)
  jobOrderForm: {
    select: {
      id: true,
      formNo: true,
      status: true,
      revision: true,
      submittedAt: true,
      decisionNote: true,
    },
  },
  logs: { orderBy: { createdAt: 'asc' } },
  feedback: true,
} satisfies Prisma.ReportInclude;

/** Refused: the reporter has used this month's reports (429 Too Many Requests). */
class ReportLimitReached extends HttpException {
  constructor(message: string) {
    super({ statusCode: HttpStatus.TOO_MANY_REQUESTS, message, error: 'Monthly report limit' }, HttpStatus.TOO_MANY_REQUESTS);
  }
}

/** Shown to a reporter whose report repeats one still being handled. */
export const SIMILAR_ONGOING =
  'A similar report is already being processed. Please report a different issue or try submitting again later.';

@Injectable()
export class ReportsService {
  constructor(
    private prisma: PrismaService,
    private events: EventsGateway,
    private storage: PhotoStorageService,
    private priority: PriorityService,
    private notifications: NotificationsService,
  ) {}

  // dropdown data for the mobile report form
  async options() {
    const [categories, locations] = await Promise.all([
      this.prisma.issueCategory.findMany({
        include: { defaultTradeUnit: { select: { id: true, name: true } } },
      }),
      // retired locations stay in the database for their old reports, but
      // are not offered for new ones
      this.prisma.location.findMany({ where: { isActive: true } }),
    ]);
    // natural order, so "LR 5" comes before "LR 10" and "2nd Floor" before "10th"
    const natural = (a: string, b: string) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    locations.sort(
      (a, b) =>
        natural(a.building, b.building) ||
        natural(a.floor, b.floor) ||
        natural(a.room, b.room),
    );
    // each room lists the categories that can be reported there (all of
    // them when the room has no rule); the form shows only those
    const idByName = new Map(categories.map((c) => [c.name, c.id]));
    const allIds = categories.map((c) => c.id);
    const withCategories = locations.map((l) => {
      const names = allowedCategoryNames(l);
      return {
        ...l,
        categoryIds: names ? names.map((n) => idByName.get(n)).filter((id): id is string => !!id) : allIds,
      };
    });
    // grouped, in the order reporters see them ("Other" last), with what each covers
    return { categories: arrangeCategories(categories), locations: withCategories, urgencies: Object.values(Urgency) };
  }

  async create(
    userId: string,
    dto: CreateReportDto,
    file: Express.Multer.File,
  ) {
    const category = await this.prisma.issueCategory.findUnique({
      where: { id: dto.categoryId },
    });
    if (!category) throw new NotFoundException('Category not found');

    const location = await this.prisma.location.findUnique({
      where: { id: dto.locationId },
    });
    if (!location || !location.isActive) {
      throw new NotFoundException('Location not found');
    }
    // only the kinds of problem that make sense in this room
    const allowed = allowedCategoryNames(location);
    if (allowed && !allowed.includes(category.name)) {
      throw new BadRequestException(
        `${category.name} can't be reported for ${location.room}. Choose another kind of problem.`,
      );
    }

    // monthly limit (see report-limit.ts): checked before the photo upload,
    // and again inside the transaction below so two quick sends can't both pass
    const before = await this.allowance(userId);
    if (before.message) throw new ReportLimitReached(before.message);

    // one report per problem: refused while the same kind of problem in the
    // same room is still being handled (by anyone's report)
    if (await this.similarOngoing(dto.locationId, dto.categoryId)) {
      throw new ConflictException(SIMILAR_ONGOING);
    }

    // first estimate of the priority from the report itself
    const initial = scorePriority({
      categorySeverity: category.severity,
      affectedPeople: dto.affectedPeople ?? null,
      safetyHazard: dto.safetyHazard ?? null,
      blocksUse: dto.blocksUse ?? null,
    });

    // the photo goes to storage first, under the report's own folder; if the
    // database write then fails, the uploaded object is removed again
    const reportId = randomUUID();
    const photoPath = await this.storage.uploadImage(
      file.buffer,
      `reports/${reportId}`,
    );

    let created;
    try {
      created = await this.prisma.$transaction(async (tx) => {
        if (before.limit !== null) {
          // one send at a time per reporter, then count again
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'report-limit:' + userId}))`;
          const now = await this.allowance(userId, tx);
          if (now.message) throw new ReportLimitReached(now.message);
        }
        const report = await tx.report.create({
          data: {
            id: reportId,
            reporterId: userId,
            locationId: dto.locationId,
            categoryId: dto.categoryId,
            // rule-based routing: category -> default trade unit
            proposedTradeUnitId: category.defaultTradeUnitId,
            description: dto.description,
            // set by the system, never by the reporter (recalculated right after)
            urgency: URGENCY_FOR_LEVEL[initial.level],
            priority: initial.level,
            autoPriority: initial.level,
            priorityScore: initial.score,
            affectedPeople: dto.affectedPeople ?? null,
            safetyHazard: dto.safetyHazard ?? null,
            blocksUse: dto.blocksUse ?? null,
            photos: { create: [{ storageUrl: photoPath }] },
          },
        });

        await tx.statusLog.create({
          data: {
            reportId: report.id,
            newStatus: Status.SUBMITTED,
            remarks: 'Report submitted',
            changedById: userId,
          },
        });

        return tx.report.findUnique({
          where: { id: report.id },
          include: reportInclude,
        });
      });
    } catch (e) {
      await this.storage.removeQuietly(photoPath);
      throw e;
    }

    if (created) {
      this.events.statusChanged(
        {
          reportId: created.id,
          jobOrderId: null,
          status: Status.SUBMITTED,
          message: 'New report submitted',
        },
        [userId],
      );
      this.notifications.emit({ type: 'report.submitted', reportId: created.id, actorId: userId });
    }
    if (!created) return created;
    try {
      await this.priority.recalculate(created.id);
    } catch {
      // the first estimate above stays; the coordinator can still review it
    }
    this.notifications.emitPriorityReview([created.id]);
    return forReporter(
      await this.prisma.report.findUnique({
        where: { id: created.id },
        include: reportInclude,
      }),
    );
  }

  // coordinator confirms or changes the proposed trade unit
  async routeReport(id: string, userId: string, dto: RouteReportDto) {
    const report = await this.prisma.report.findUnique({
      where: { id },
      include: { jobOrder: true, proposedTradeUnit: true },
    });
    if (!report) throw new NotFoundException('Report not found');
    if (report.jobOrder) {
      throw new BadRequestException(
        'A job order already exists for this report',
      );
    }

    const unit = await this.prisma.tradeUnit.findUnique({
      where: { id: dto.tradeUnitId },
    });
    if (!unit) throw new NotFoundException('Trade unit not found');

    const sameUnit = report.proposedTradeUnitId === unit.id;

    // nothing changed: don't write a duplicate log entry
    if (sameUnit && report.status === Status.UNDER_REVIEW) {
      return this.prisma.report.findUnique({
        where: { id },
        include: reportInclude,
      });
    }

    const note = sameUnit
      ? `Routing to ${unit.name} confirmed`
      : `Reassigned from ${report.proposedTradeUnit.name} to ${unit.name}`;

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.report.update({
        where: { id },
        data: { proposedTradeUnitId: unit.id, status: Status.UNDER_REVIEW },
      });
      await tx.statusLog.create({
        data: {
          reportId: id,
          oldStatus: report.status,
          newStatus: Status.UNDER_REVIEW,
          remarks: dto.remarks ? `${note}: ${dto.remarks}` : note,
          changedById: userId,
        },
      });
      return tx.report.findUnique({ where: { id }, include: reportInclude });
    });

    this.events.statusChanged(
      {
        reportId: id,
        jobOrderId: null,
        status: Status.UNDER_REVIEW,
        message: note,
      },
      [report.reporterId],
    );
    this.notifications.emit({ type: 'report.routed', reportId: id, actorId: userId, note });
    return updated;
  }

  // A coordinator opened a new report: it is now Under review. Only a
  // Submitted report without a job order changes; opening it again does nothing.
  async startReview(id: string, userId: string) {
    const report = await this.prisma.report.findUnique({
      where: { id },
      select: { id: true, reporterId: true },
    });
    if (!report) throw new NotFoundException('Report not found');

    const note = 'Opened by the coordinator for review';
    const changed = await this.prisma.$transaction(async (tx) => {
      // the status check inside the update keeps two coordinators opening
      // the report at once from both logging it
      const res = await tx.report.updateMany({
        where: { id, status: Status.SUBMITTED, jobOrder: null },
        data: { status: Status.UNDER_REVIEW },
      });
      if (res.count === 0) return false;
      await tx.statusLog.create({
        data: {
          reportId: id,
          oldStatus: Status.SUBMITTED,
          newStatus: Status.UNDER_REVIEW,
          remarks: note,
          changedById: userId,
        },
      });
      return true;
    });
    if (!changed) return { changed: false };

    this.events.statusChanged(
      { reportId: id, jobOrderId: null, status: Status.UNDER_REVIEW, message: note },
      [report.reporterId],
    );
    // the reporter is told "Your ... report is being reviewed."
    this.notifications.emit({ type: 'report.routed', reportId: id, actorId: userId, note: '' });
    return { changed: true };
  }

  /** How many reports this reporter may still send this month. */
  async allowance(userId: string, db: Prisma.TransactionClient = this.prisma): Promise<ReportAllowance> {
    const limit = reportsPerMonth();
    const { start, next } = monthWindow();
    const used = await db.report.count({ where: { reporterId: userId, createdAt: { gte: start } } });
    return allowance(limit, used, next);
  }

  async findMine(userId: string, archived = false) {
    const reports = await this.prisma.report.findMany({
      where: { reporterId: userId, ...reporterArchivedWhere(archived) },
      include: reportInclude,
      orderBy: { createdAt: 'desc' },
    });
    return reports.map(forReporter);
  }

  /**
   * Whether the same kind of problem in the same room (building, floor and
   * room) already has a report still being handled, whoever sent it.
   */
  async similarOngoing(locationId: string, categoryId: string) {
    const found = await this.prisma.report.findFirst({
      where: { locationId, categoryId, status: { notIn: [Status.CLOSED, Status.CANCELLED] } },
      select: { id: true },
    });
    return found !== null;
  }

  // coordinators/admins: includes priority
  findAll(filters: ListReportsDto) {
    return this.prisma.report.findMany({
      where: {
        archivedAt: null,
        status: filters.status,
        urgency: filters.urgency,
        categoryId: filters.categoryId,
      },
      include: reportInclude,
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string, user: { userId: string; role: Role }) {
    const report = await this.prisma.report.findUnique({
      where: { id },
      include: reportInclude,
    });
    if (!report) throw new NotFoundException('Report not found');

    const isStaff = can(user.role, P.GSO_MANAGE);
    if (!isStaff && report.reporterId !== user.userId) {
      throw new ForbiddenException('You cannot view this report');
    }
    return isStaff ? report : forReporter(report);
  }

  async addFeedback(id: string, userId: string, dto: CreateFeedbackDto) {
    const report = await this.prisma.report.findUnique({
      where: { id },
      include: { feedback: true, jobOrder: true },
    });
    if (!report) throw new NotFoundException('Report not found');
    if (report.reporterId !== userId) {
      throw new ForbiddenException('You can only rate your own reports');
    }
    if (report.status !== Status.CLOSED) {
      throw new BadRequestException(
        'Feedback can be given once the work is verified and closed',
      );
    }
    if (report.feedback) {
      throw new ConflictException(
        'Feedback was already submitted for this report',
      );
    }

    try {
      await this.prisma.feedback.create({
        data: {
          reportId: id,
          reporterId: userId,
          rating: dto.rating,
          comment: dto.comment?.trim() || null,
        },
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        throw new ConflictException(
          'Feedback was already submitted for this report',
        );
      }
      throw e;
    }

    this.events.statusChanged(
      {
        reportId: id,
        jobOrderId: report.jobOrder?.id ?? null,
        status: report.status,
        message: 'Feedback received',
      },
      [userId],
    );
    return forReporter(
      await this.prisma.report.findUnique({
        where: { id },
        include: reportInclude,
      }),
    );
  }
}
