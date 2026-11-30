// Who may do what. Every access check in the API goes through these keys (the
// @Permissions decorator, or can() in a service), never through role names, so
// changing what a role may do is a change to this one table.
import { Role } from '@prisma/client';

export const P = {
  // the GSO workflow: reports, forms, job orders, technicians, analytics, archive
  GSO_MANAGE: 'gso.manage',
  // a reporter's own reports and Job Order Forms
  FORMS_OWN: 'forms.own',
  // a technician's own jobs
  JOBS_WORK: 'jobs.work',

  ACCOUNTS_VIEW: 'accounts.view',
  ACCOUNTS_CREATE: 'accounts.create',
  ACCOUNTS_EDIT: 'accounts.edit',
  ACCOUNTS_DEACTIVATE: 'accounts.deactivate',
  ACCOUNTS_REACTIVATE: 'accounts.reactivate',
  ACCOUNTS_RESET_PASSWORD: 'accounts.reset_password',
  ACCOUNTS_ASSIGN_ROLE: 'accounts.assign_role',
  ACCOUNTS_MANAGE_SUPER_ADMINS: 'accounts.manage_super_admins',
  ACCOUNTS_MANAGE_DEVELOPERS: 'accounts.manage_developers',
  SESSIONS_REVOKE: 'sessions.revoke',

  ROLES_VIEW: 'roles.view',
  AUDIT_VIEW_ALL: 'audit.view_all',
  SETTINGS_MANAGE: 'settings.manage',

  DEV_HEALTH_VIEW: 'dev.health.view',
  DEV_API_DOCS_VIEW: 'dev.api_docs.view',
  DEV_LOGS_VIEW: 'dev.logs.view',
  DEV_FEATURE_FLAGS_MANAGE: 'dev.feature_flags.manage',
  DEV_MAINTENANCE_TOGGLE: 'dev.maintenance_mode.toggle',
  DEV_TEST_ACCOUNTS_MANAGE: 'dev.test_accounts.manage',
} as const;

export type Permission = (typeof P)[keyof typeof P];

const ACCOUNTS_ALL: Permission[] = [
  P.ACCOUNTS_VIEW,
  P.ACCOUNTS_CREATE,
  P.ACCOUNTS_EDIT,
  P.ACCOUNTS_DEACTIVATE,
  P.ACCOUNTS_REACTIVATE,
  P.ACCOUNTS_RESET_PASSWORD,
  P.ACCOUNTS_ASSIGN_ROLE,
  P.ACCOUNTS_MANAGE_SUPER_ADMINS,
  P.ACCOUNTS_MANAGE_DEVELOPERS,
  P.SESSIONS_REVOKE,
];

const CAMPUS_ADMIN: Permission[] = [P.GSO_MANAGE, P.ACCOUNTS_VIEW];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  REPORTER: [P.FORMS_OWN],
  TECHNICIAN: [P.JOBS_WORK],
  COORDINATOR: [P.GSO_MANAGE],
  // Campus Admin: every GSO privilege; accounts are read-only
  ADMIN: CAMPUS_ADMIN,
  // everything a Campus Admin has, plus accounts, roles, settings, the whole
  // audit log, and the system switches (maintenance, feature flags, health)
  SUPER_ADMIN: [
    ...CAMPUS_ADMIN,
    ...ACCOUNTS_ALL,
    P.ROLES_VIEW,
    P.AUDIT_VIEW_ALL,
    P.SETTINGS_MANAGE,
    P.DEV_HEALTH_VIEW,
    P.DEV_MAINTENANCE_TOGGLE,
    P.DEV_FEATURE_FLAGS_MANAGE,
  ],
  // technical branch: no GSO work and no real accounts. accounts.view shows
  // a masked list (no Super Admins).
  DEVELOPER: [
    P.ACCOUNTS_VIEW,
    P.DEV_HEALTH_VIEW,
    P.DEV_API_DOCS_VIEW,
    P.DEV_LOGS_VIEW,
    P.DEV_FEATURE_FLAGS_MANAGE,
    P.DEV_MAINTENANCE_TOGGLE,
    P.DEV_TEST_ACCOUNTS_MANAGE,
  ],
};

export function can(role: Role | null | undefined, permission: Permission): boolean {
  return !!role && ROLE_PERMISSIONS[role].includes(permission);
}

/** Roles that hold a permission (e.g. who gets the GSO's notifications). */
export function rolesWith(permission: Permission): Role[] {
  return (Object.keys(ROLE_PERMISSIONS) as Role[]).filter((r) => can(r, permission));
}

/** Roles that may only be given or changed by someone allowed to manage them. */
export function protectedRolePermission(role: Role): Permission | null {
  if (role === Role.SUPER_ADMIN) return P.ACCOUNTS_MANAGE_SUPER_ADMINS;
  if (role === Role.DEVELOPER) return P.ACCOUNTS_MANAGE_DEVELOPERS;
  return null;
}

export const ACCOUNT_MANAGEMENT_DENIED = 'Account management is restricted to Super Admin.';

/** The production check for developer tools that must not touch real data. */
export function appEnv(): 'production' | 'staging' | 'development' {
  const v = (process.env.APP_ENV ?? (process.env.NODE_ENV === 'production' ? 'production' : 'development')).toLowerCase();
  return v === 'production' || v === 'staging' ? v : 'development';
}
