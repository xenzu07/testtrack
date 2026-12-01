import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { hashPassword } from '../auth/password';
import { ACCOUNT_MANAGEMENT_DENIED, P, Permission, can, protectedRolePermission } from '../auth/permissions';
import type { SessionUser } from '../auth/session';
import { AuditRequest, AuditService, diff } from '../audit/audit.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { studentNumberFor } from './student-number';

// never return passwordHash
export const userSelect = {
  id: true,
  fullName: true,
  email: true,
  role: true,
  userType: true,
  studentNumber: true,
  isActive: true,
  isTestAccount: true,
  mustChangePassword: true,
  tradeUnit: { select: { id: true, name: true } },
} satisfies Prisma.UserSelect;

type ListedUser = Prisma.UserGetPayload<{ select: typeof userSelect }>;

export const LAST_SUPER_ADMIN = 'There must always be at least one active Super Admin.';

/** "Juan Dela Cruz" -> "J*** D*** C***" (for Developers in production data). */
export const maskName = (s: string) =>
  s
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => `${w[0]}***`)
    .join(' ');
/** "juan@cvsu.edu.ph" -> "j***@cvsu.edu.ph" */
export const maskEmail = (s: string) => {
  const [local, domain] = s.split('@');
  return `${local?.[0] ?? ''}***@${domain ?? ''}`;
};

// Account management. The route guard checks the broad permission; the rules
// that depend on who the target is (Super Admins, Developers, the last Super
// Admin, oneself) are checked here, on the server, whatever the client sends.
@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  private need(actor: SessionUser, permission: Permission) {
    if (can(actor.role, permission)) return;
    // denied attempts are logged too (the request is refused either way)
    void this.audit.log(
      { userId: actor.userId, role: actor.role },
      { action: 'access.denied', targetType: 'permission', targetId: permission },
    );
    throw new ForbiddenException(ACCOUNT_MANAGEMENT_DENIED);
  }

  // Super Admin and Developer accounts are handled only by those allowed to
  private needForRole(actor: SessionUser, role: Role) {
    const p = protectedRolePermission(role);
    if (p) this.need(actor, p);
  }

  /** Sensitive actions ask for the actor's own password again. */
  private async reauth(actor: SessionUser, currentPassword: string | undefined) {
    if (!currentPassword) throw new BadRequestException('Enter your password to confirm this change.');
    const me = await this.prisma.user.findUnique({ where: { id: actor.userId }, select: { passwordHash: true } });
    if (!me || !(await bcrypt.compare(currentPassword, me.passwordHash))) {
      throw new BadRequestException('Your password is incorrect.');
    }
  }

  private async activeSuperAdmins() {
    return this.prisma.user.count({ where: { role: Role.SUPER_ADMIN, isActive: true } });
  }

  async list(actor: SessionUser): Promise<ListedUser[]> {
    const users = await this.prisma.user.findMany({
      select: userSelect,
      orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
    });
    // full details for those who manage or look up accounts (Campus Admin
    // read-only, Super Admin); Developers see a masked list without Super
    // Admins (test accounts unmasked)
    if (actor.role !== Role.DEVELOPER) return users;
    return users
      .filter((u) => u.role !== Role.SUPER_ADMIN)
      .map((u) => (u.isTestAccount ? u : { ...u, fullName: maskName(u.fullName), email: maskEmail(u.email), studentNumber: u.studentNumber ? '*********' : null }));
  }

  private async resolveTradeUnit(role: Role, tradeUnitId?: string | null) {
    if (role !== Role.TECHNICIAN) return null;
    if (!tradeUnitId) {
      throw new BadRequestException('A trade unit is required for technicians');
    }
    const unit = await this.prisma.tradeUnit.findUnique({ where: { id: tradeUnitId } });
    if (!unit) throw new NotFoundException('Trade unit not found');
    return unit.id;
  }

  private rethrow(e: unknown): never {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      // the unique field(s): a string or a list of names, depending on the database
      const target = JSON.stringify((e.meta as { target?: unknown } | undefined)?.target ?? '');
      throw new ConflictException(
        target.includes('studentNumber') ? 'That student number is already registered' : 'That email is already registered',
      );
    }
    throw e;
  }

  async create(actor: SessionUser, dto: CreateUserDto, req?: AuditRequest) {
    this.need(actor, P.ACCOUNTS_CREATE);
    this.needForRole(actor, dto.role);
    if (dto.role === Role.SUPER_ADMIN) await this.reauth(actor, dto.currentPassword);
    const tradeUnitId = await this.resolveTradeUnit(dto.role, dto.tradeUnitId);
    const userType = dto.role === Role.REPORTER ? dto.userType?.trim() || null : null;
    const studentNumber = studentNumberFor(dto.role, userType, dto.studentNumber);
    if (dto.role === Role.REPORTER && userType?.toLowerCase() === 'student' && !studentNumber) {
      throw new BadRequestException('Enter the student number of this student');
    }
    let created: ListedUser;
    try {
      created = await this.prisma.user.create({
        data: {
          fullName: dto.fullName.trim(),
          email: dto.email.trim().toLowerCase(),
          passwordHash: await hashPassword(dto.password),
          role: dto.role,
          userType,
          studentNumber,
          tradeUnitId,
          // a new Super Admin or Developer sets their own password first
          mustChangePassword: dto.role === Role.SUPER_ADMIN || dto.role === Role.DEVELOPER,
        },
        select: userSelect,
      });
    } catch (e) {
      this.rethrow(e);
    }
    await this.audit.log(
      { userId: actor.userId, role: actor.role },
      {
        action: 'account.create',
        targetType: 'user',
        targetId: created.id,
        changes: { email: created.email, role: created.role, fullName: created.fullName },
      },
      req,
    );
    return created;
  }

  async update(actor: SessionUser, id: string, dto: UpdateUserDto, req?: AuditRequest) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found');

    const role = dto.role ?? user.role;
    const roleChanged = role !== user.role;
    const deactivating = dto.isActive === false && user.isActive;
    const reactivating = dto.isActive === true && !user.isActive;
    const editing = ['fullName', 'email', 'userType', 'studentNumber', 'tradeUnitId'].some(
      (k) => dto[k as keyof UpdateUserDto] !== undefined,
    );

    if (id === actor.userId && (deactivating || roleChanged)) {
      throw new BadRequestException('You cannot deactivate your own account or change your own role');
    }
    // each kind of change needs its own permission
    if (editing) this.need(actor, P.ACCOUNTS_EDIT);
    if (deactivating) this.need(actor, P.ACCOUNTS_DEACTIVATE);
    if (reactivating) this.need(actor, P.ACCOUNTS_REACTIVATE);
    if (roleChanged) this.need(actor, P.ACCOUNTS_ASSIGN_ROLE);
    if (!editing && !deactivating && !reactivating && !roleChanged) this.need(actor, P.ACCOUNTS_EDIT);
    // touching a Super Admin or Developer, or making someone one
    this.needForRole(actor, user.role);
    if (roleChanged) this.needForRole(actor, role);

    // the system always keeps one active Super Admin
    if (user.role === Role.SUPER_ADMIN && user.isActive && (deactivating || roleChanged)) {
      if ((await this.activeSuperAdmins()) <= 1) throw new BadRequestException(LAST_SUPER_ADMIN);
    }
    // deactivating anyone, or making or demoting a Super Admin, asks for the password
    if (deactivating || (roleChanged && (role === Role.SUPER_ADMIN || user.role === Role.SUPER_ADMIN))) {
      await this.reauth(actor, dto.currentPassword);
    }

    const tradeUnitId = await this.resolveTradeUnit(role, dto.tradeUnitId ?? user.tradeUnitId);

    // a role change or deactivation ends the user's existing sessions
    const endSessions = roleChanged || deactivating;
    const userType =
      role === Role.REPORTER ? (dto.userType !== undefined ? dto.userType.trim() || null : user.userType) : null;
    const next = {
      fullName: dto.fullName?.trim(),
      email: dto.email?.trim().toLowerCase(),
      role,
      userType,
      studentNumber: studentNumberFor(role, userType, dto.studentNumber !== undefined ? dto.studentNumber : user.studentNumber),
      tradeUnitId,
      isActive: dto.isActive,
    };
    let updated: ListedUser;
    try {
      // pushes stop with the sessions: a deactivated or re-roled account must
      // not keep receiving another role's notifications
      if (endSessions) await this.prisma.pushDevice.deleteMany({ where: { userId: id } });
      updated = await this.prisma.user.update({
        where: { id },
        data: { ...(endSessions ? { tokenVersion: { increment: 1 } } : {}), ...next },
        select: userSelect,
      });
    } catch (e) {
      this.rethrow(e);
    }
    const changes = diff(user as unknown as Record<string, unknown>, next) as Prisma.InputJsonValue;
    const action = deactivating
      ? 'account.deactivate'
      : reactivating
        ? 'account.reactivate'
        : roleChanged
          ? 'account.role_change'
          : 'account.edit';
    await this.audit.log({ userId: actor.userId, role: actor.role }, { action, targetType: 'user', targetId: id, changes }, req);
    return updated;
  }

  async resetPassword(actor: SessionUser, id: string, dto: ResetPasswordDto, req?: AuditRequest) {
    this.need(actor, P.ACCOUNTS_RESET_PASSWORD);
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    this.needForRole(actor, user.role);
    await this.prisma.user.update({
      where: { id },
      // the reset also signs the user out everywhere
      data: {
        passwordHash: await hashPassword(dto.newPassword),
        tokenVersion: { increment: 1 },
      },
    });
    await this.prisma.pushDevice.deleteMany({ where: { userId: id } });
    await this.audit.log({ userId: actor.userId, role: actor.role }, { action: 'account.password_reset', targetType: 'user', targetId: id }, req);
    return { ok: true };
  }

  /** Ends every session of a user right away (force sign-out). */
  async revokeSessions(actor: SessionUser, id: string, req?: AuditRequest) {
    this.need(actor, P.SESSIONS_REVOKE);
    const user = await this.prisma.user.findUnique({ where: { id }, select: { id: true, role: true } });
    if (!user) throw new NotFoundException('User not found');
    this.needForRole(actor, user.role);
    await this.prisma.user.update({ where: { id }, data: { tokenVersion: { increment: 1 } } });
    await this.prisma.pushDevice.deleteMany({ where: { userId: id } });
    await this.audit.log({ userId: actor.userId, role: actor.role }, { action: 'account.sessions_revoke', targetType: 'user', targetId: id }, req);
    return { ok: true };
  }
}
