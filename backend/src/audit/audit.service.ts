import { Injectable, Logger } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditActor {
  userId: string | null;
  role: Role | null;
}

export interface AuditEntry {
  action: string;
  targetType?: string;
  targetId?: string;
  changes?: Prisma.InputJsonValue;
}

// the request bits the log keeps (from an Express request)
export interface AuditRequest {
  ip?: string;
  socket?: { remoteAddress?: string };
  headers?: Record<string, string | string[] | undefined>;
}

/** Before/after of only the fields that changed. */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>) {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, v] of Object.entries(after)) {
    // undefined (not sent) is skipped; missing and null count as the same
    if (v !== undefined && JSON.stringify(before[k] ?? null) !== JSON.stringify(v ?? null)) out[k] = { from: before[k] ?? null, to: v };
  }
  return out;
}

// Append-only audit log (see the AuditLog model). Writing never blocks or
// breaks the action being logged: a failure is only written to the server log.
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private prisma: PrismaService) {}

  async log(actor: AuditActor, entry: AuditEntry, req?: AuditRequest) {
    const ua = req?.headers?.['user-agent'];
    try {
      await this.prisma.auditLog.create({
        data: {
          actorUserId: actor.userId,
          actorRole: actor.role,
          action: entry.action,
          targetType: entry.targetType ?? null,
          targetId: entry.targetId ?? null,
          changes: entry.changes ?? Prisma.JsonNull,
          ipAddress: req?.ip ?? req?.socket?.remoteAddress ?? null,
          userAgent: (Array.isArray(ua) ? ua[0] : ua)?.slice(0, 300) ?? null,
        },
      });
    } catch (e) {
      this.logger.error(`Could not write audit entry ${entry.action}: ${String(e)}`);
    }
  }

  /**
   * Entries, newest first. `technicalOnly` limits them to developer actions
   * (dev.*), for Developers who must not see other admins' account actions.
   */
  async list(q: {
    technicalOnly: boolean;
    actor?: string;
    action?: string;
    targetType?: string;
    from?: Date;
    to?: Date;
    take?: number;
    before?: Date;
  }) {
    const action =
      q.technicalOnly && q.action && !q.action.startsWith('dev.')
        ? '\u0000none'
        : q.action ?? (q.technicalOnly ? 'dev.' : undefined);
    const take = Math.min(Math.max(q.take ?? 50, 1), 200);
    const rows = await this.prisma.auditLog.findMany({
      where: {
        actorUserId: q.actor || undefined,
        action: action ? { startsWith: action } : undefined,
        targetType: q.targetType || undefined,
        createdAt: {
          gte: q.from,
          lte: q.to,
          ...(q.before ? { lt: q.before } : {}),
        },
      },
      orderBy: { createdAt: 'desc' },
      take: take + 1,
    });
    // names of the people involved, for the page
    const ids = [...new Set(rows.flatMap((r) => [r.actorUserId, r.targetType === 'user' ? r.targetId : null]))].filter(
      (x): x is string => !!x,
    );
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, email: true } });
    const byId = new Map(users.map((u) => [u.id, u]));
    return {
      items: rows.slice(0, take).map((r) => ({
        ...r,
        actor: r.actorUserId ? byId.get(r.actorUserId) ?? null : null,
        target: r.targetType === 'user' && r.targetId ? byId.get(r.targetId) ?? null : null,
      })),
      hasMore: rows.length > take,
    };
  }
}
