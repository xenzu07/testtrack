import { SetMetadata } from '@nestjs/common';
import { Role } from '@prisma/client';
import type { Permission } from './permissions';

export const ROLES_KEY = 'roles';
/** Only these roles (for routes that are about a role's own things). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

export const PERMISSIONS_KEY = 'permissions';
/** Allowed when the user's role holds ANY of these permissions (see permissions.ts). */
export const Permissions = (...permissions: Permission[]) => SetMetadata(PERMISSIONS_KEY, permissions);
