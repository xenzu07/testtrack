import { Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Permissions } from '../auth/roles.decorator';
import { P, ROLE_PERMISSIONS } from '../auth/permissions';
import { AuditService, diff } from '../audit/audit.service';
import { SettingsService } from './settings.service';
import { SettingsDto } from './dto';

// what each permission lets a role do (the Roles & Permissions page)
const PERMISSION_TEXT: Record<string, string> = {
  [P.GSO_MANAGE]: 'GSO work: reports, forms, job orders, technicians, analytics, archive',
  [P.FORMS_OWN]: 'Own reports and Job Order Forms',
  [P.JOBS_WORK]: 'Own technician jobs',
  [P.ACCOUNTS_VIEW]: 'Look up accounts',
  [P.ACCOUNTS_CREATE]: 'Create accounts',
  [P.ACCOUNTS_EDIT]: 'Edit accounts',
  [P.ACCOUNTS_DEACTIVATE]: 'Deactivate accounts',
  [P.ACCOUNTS_REACTIVATE]: 'Reactivate accounts',
  [P.ACCOUNTS_RESET_PASSWORD]: 'Reset passwords',
  [P.ACCOUNTS_ASSIGN_ROLE]: 'Change roles',
  [P.ACCOUNTS_MANAGE_SUPER_ADMINS]: 'Manage Super Admin accounts',
  [P.ACCOUNTS_MANAGE_DEVELOPERS]: 'Manage Developer accounts',
  [P.SESSIONS_REVOKE]: 'Sign a user out everywhere',
  [P.ROLES_VIEW]: 'See roles and permissions',
  [P.AUDIT_VIEW_ALL]: 'See the whole audit log',
  [P.SETTINGS_MANAGE]: 'Change system settings',
  [P.DEV_HEALTH_VIEW]: 'System health',
  [P.DEV_API_DOCS_VIEW]: 'API documentation (route list)',
  [P.DEV_LOGS_VIEW]: 'Technical audit entries',
  [P.DEV_FEATURE_FLAGS_MANAGE]: 'Feature flags',
  [P.DEV_MAINTENANCE_TOGGLE]: 'Maintenance mode (and signing in during it)',
  [P.DEV_TEST_ACCOUNTS_MANAGE]: 'Test accounts (not in production)',
};

@Controller('settings')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SettingsController {
  constructor(
    private settings: SettingsService,
    private audit: AuditService,
  ) {}

  @Get()
  @Permissions(P.SETTINGS_MANAGE)
  get() {
    return this.settings.all();
  }

  @Patch()
  @Permissions(P.SETTINGS_MANAGE)
  async update(@Req() req: any, @Body() dto: SettingsDto) {
    const { before, after } = await this.settings.update(dto, req.user.userId);
    await this.audit.log(
      { userId: req.user.userId, role: req.user.role },
      { action: 'settings.update', targetType: 'setting', targetId: 'system', changes: diff(before, after) as Prisma.InputJsonValue },
      req,
    );
    return after;
  }

  @Get('roles')
  @Permissions(P.ROLES_VIEW)
  roles() {
    return {
      permissions: Object.values(P).map((key) => ({ key, text: PERMISSION_TEXT[key] ?? key })),
      roles: ROLE_PERMISSIONS,
    };
  }
}
