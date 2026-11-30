// What the signed-in user may see. The list of permissions comes from the
// server at sign-in (see backend src/auth/permissions.ts), so this file never
// decides access itself; the server checks every request again.
import type { Role } from './types';

export const P = {
  GSO_MANAGE: 'gso.manage',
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

// Used only when the server sent no permission list (an API older than the
// roles update, or a session saved before it), so the dashboard never shows an
// empty sidebar. It matches backend src/auth/permissions.ts; the server still
// checks every request, so this can only show a page, never allow an action.
const FALLBACK: Partial<Record<Role, string[]>> = {
  COORDINATOR: [P.GSO_MANAGE],
  ADMIN: [P.GSO_MANAGE, P.ACCOUNTS_VIEW, P.ACCOUNTS_CREATE, P.ACCOUNTS_EDIT, P.ACCOUNTS_DEACTIVATE, P.ACCOUNTS_REACTIVATE, P.ACCOUNTS_RESET_PASSWORD, P.ACCOUNTS_ASSIGN_ROLE],
};

function permissionsOf(user: { permissions?: string[]; role?: Role }): string[] {
  if (user.permissions && user.permissions.length > 0) return user.permissions;
  return (user.role && FALLBACK[user.role]) || [];
}

export function can(user: { permissions?: string[]; role?: Role } | null | undefined, ...any: Permission[]): boolean {
  if (!user) return false;
  const mine = permissionsOf(user);
  return any.some((p) => mine.includes(p));
}

export const ROLE_LABEL: Record<Role, string> = {
  REPORTER: 'Reporter',
  TECHNICIAN: 'Technician',
  COORDINATOR: 'Coordinator',
  ADMIN: 'Campus Admin',
  SUPER_ADMIN: 'Super Admin',
  DEVELOPER: 'Developer',
};

/** Roles that use this dashboard (reporters and technicians use the phone app). */
export const DASHBOARD_ROLES: Role[] = ['COORDINATOR', 'ADMIN', 'SUPER_ADMIN', 'DEVELOPER'];

/** Where a user lands: the GSO overview, or the developer tools. */
export function homePath(user: { permissions?: string[]; role?: Role } | null | undefined): string {
  if (can(user, P.GSO_MANAGE)) return '/overview';
  if (can(user, P.DEV_HEALTH_VIEW)) return '/dev/health';
  if (can(user, P.ACCOUNTS_VIEW)) return '/users';
  return '/notifications';
}
