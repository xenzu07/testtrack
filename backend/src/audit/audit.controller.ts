import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Permissions } from '../auth/roles.decorator';
import { P, appEnv, can } from '../auth/permissions';
import { maskEmail, maskName } from '../users/users.service';
import { AuditService } from './audit.service';

const date = (s?: string) => {
  if (!s) return undefined;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

// The audit log: Super Admins see everything; Developers only the technical
// entries (developer actions), with people's details masked in production.
@Controller('audit')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AuditController {
  constructor(private audit: AuditService) {}

  @Get()
  @Permissions(P.AUDIT_VIEW_ALL, P.DEV_LOGS_VIEW)
  async list(
    @Req() req: any,
    @Query('actor') actor?: string,
    @Query('action') action?: string,
    @Query('targetType') targetType?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('before') before?: string,
    @Query('take') take?: string,
  ) {
    const technicalOnly = !can(req.user.role, P.AUDIT_VIEW_ALL);
    const toDate = date(to);
    // "to" is a whole day
    if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(to ?? '')) toDate.setUTCHours(23, 59, 59, 999);
    const res = await this.audit.list({
      technicalOnly,
      actor,
      action,
      targetType,
      from: date(from),
      to: toDate,
      before: date(before),
      take: take ? Number(take) : undefined,
    });
    if (!(technicalOnly && appEnv() === 'production')) return res;
    const mask = (u: { id: string; fullName: string; email: string } | null) =>
      u ? { ...u, fullName: maskName(u.fullName), email: maskEmail(u.email) } : null;
    return { ...res, items: res.items.map((i) => ({ ...i, actor: mask(i.actor), target: mask(i.target), ipAddress: null })) };
  }
}
