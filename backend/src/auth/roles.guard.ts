import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../system/settings.service';
import { PERMISSIONS_KEY, ROLES_KEY } from './roles.decorator';
import { ACCOUNT_MANAGEMENT_DENIED, P, Permission, can } from './permissions';
import type { SessionUser } from './session';

// Runs after JwtAuthGuard on every protected controller:
// 1. an account that must change its password can do nothing else first
// 2. maintenance mode lets through only those who can turn it off
// 3. the route's @Roles / @Permissions (any of them is enough)
// Denied account-management attempts are written to the audit log.
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private audit: AuditService,
    private settings: SettingsService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets);
    const permissions = this.reflector.getAllAndOverride<Permission[] | undefined>(PERMISSIONS_KEY, targets);
    const req = ctx.switchToHttp().getRequest();
    const user: SessionUser | undefined = req.user;

    if (user?.mustChangePassword) {
      throw new ForbiddenException('Please change your password before continuing.');
    }
    if (user) {
      const m = await this.settings.maintenance();
      if (m.enabled && !can(user.role, P.DEV_MAINTENANCE_TOGGLE)) throw new ServiceUnavailableException(m.message);
    }

    if (!roles && !permissions) return true;
    if (!user) return false;
    const allowed =
      (roles?.includes(user.role) ?? false) || (permissions?.some((p) => can(user.role, p)) ?? false);
    if (allowed) return true;

    const accountRoute = permissions?.some((p) => p.startsWith('accounts.') || p.startsWith('sessions.'));
    if (accountRoute) {
      await this.audit.log(
        { userId: user.userId, role: user.role },
        {
          action: 'access.denied',
          targetType: 'route',
          targetId: `${req.method} ${req.route?.path ?? req.originalUrl ?? req.url}`,
          changes: { required: permissions },
        },
        req,
      );
      throw new ForbiddenException(ACCOUNT_MANAGEMENT_DENIED);
    }
    return false;
  }
}
