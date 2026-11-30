import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Prisma, Role } from '@prisma/client';
import { readFileSync } from 'fs';
import { join } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { hashPassword } from '../auth/password';
import { appEnv } from '../auth/permissions';
import { PERMISSIONS_KEY, ROLES_KEY } from '../auth/roles.decorator';
import type { SessionUser } from '../auth/session';
import { AuditRequest, AuditService, diff } from '../audit/audit.service';
import { PushService } from '../notifications/push.service';
import { userSelect } from '../users/users.service';
import { SettingsService } from './settings.service';
import { CreateTestAccountDto, UpdateTestAccountDto } from './dto';

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'ALL', 'OPTIONS', 'HEAD'];
const FLAG_KEY = /^[a-z][a-z0-9_.-]{1,60}$/;

function version(): string {
  try {
    return (JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { version?: string }).version ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

// Developer tools: health, the route list (API docs), feature flags, test
// accounts. Every change is written to the audit log as "dev.*".
@Injectable()
export class DevService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private settings: SettingsService,
    private push: PushService,
    private discovery: DiscoveryService,
    private scanner: MetadataScanner,
    private reflector: Reflector,
  ) {}

  private log(actor: SessionUser, action: string, targetType: string, targetId: string, changes?: Prisma.InputJsonValue, req?: AuditRequest) {
    return this.audit.log({ userId: actor.userId, role: actor.role }, { action, targetType, targetId, changes }, req);
  }

  /** Test data must never be written to a production database. */
  private assertNonProduction() {
    if (appEnv() === 'production') throw new ForbiddenException('Not available in production.');
  }

  /* ------------------------------------------------------------- health */

  async health() {
    const started = Date.now();
    let db: { ok: boolean; latencyMs: number | null; error?: string };
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      db = { ok: true, latencyMs: Date.now() - started };
    } catch (e) {
      db = { ok: false, latencyMs: null, error: String(e).slice(0, 200) };
    }
    const [users, reports, openJobs] = db.ok
      ? await Promise.all([
          this.prisma.user.count({ where: { isActive: true } }),
          this.prisma.report.count(),
          this.prisma.jobOrder.count({ where: { status: { in: ['ASSIGNED', 'IN_PROGRESS', 'DELAYED'] } } }),
        ])
      : [null, null, null];
    return {
      environment: appEnv(),
      version: version(),
      node: process.version,
      uptimeSeconds: Math.round(process.uptime()),
      startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
      database: db,
      storage: { configured: !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) },
      push: this.push.status,
      maintenance: await this.settings.maintenance(),
      counts: { activeUsers: users, reports, openJobs },
    };
  }

  /* ----------------------------------------------------------- API docs */

  /** Every route with who may call it (from the controllers' decorators). */
  routes() {
    const out: { method: string; path: string; roles: string[]; permissions: string[]; public: boolean }[] = [];
    for (const wrapper of this.discovery.getControllers()) {
      const { instance, metatype } = wrapper;
      if (!instance || !metatype) continue;
      const base = (Reflect.getMetadata(PATH_METADATA, metatype) as string | undefined) ?? '';
      const proto = Object.getPrototypeOf(instance) as object;
      for (const name of this.scanner.getAllMethodNames(proto)) {
        const handler = (proto as Record<string, unknown>)[name] as (...a: unknown[]) => unknown;
        const sub = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
        const m = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;
        if (sub === undefined || m === undefined) continue;
        const roles = this.reflector.getAllAndOverride<string[] | undefined>(ROLES_KEY, [handler, metatype]) ?? [];
        const permissions = this.reflector.getAllAndOverride<string[] | undefined>(PERMISSIONS_KEY, [handler, metatype]) ?? [];
        const guards = [
          ...((Reflect.getMetadata('__guards__', metatype) as unknown[] | undefined) ?? []),
          ...((Reflect.getMetadata('__guards__', handler) as unknown[] | undefined) ?? []),
        ];
        const path = ('/' + [base, sub].filter((x) => x && x !== '/').join('/')).replace(/\/+/g, '/');
        out.push({ method: HTTP_METHODS[m] ?? String(m), path, roles, permissions, public: guards.length === 0 });
      }
    }
    return out.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  }

  /* ------------------------------------------------------ feature flags */

  flags() {
    return this.prisma.featureFlag.findMany({ orderBy: { key: 'asc' } });
  }

  async createFlag(actor: SessionUser, key: string, description: string | undefined, enabled: boolean, req?: AuditRequest) {
    const k = key.trim().toLowerCase();
    if (!FLAG_KEY.test(k)) {
      throw new BadRequestException('Use 2 to 61 lowercase letters, numbers, dots, dashes or underscores, starting with a letter.');
    }
    try {
      const flag = await this.prisma.featureFlag.create({
        data: { key: k, description: description?.trim() || null, enabled, updatedById: actor.userId },
      });
      await this.log(actor, 'dev.feature_flag.create', 'feature_flag', k, { enabled, description: flag.description }, req);
      return flag;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('A feature flag with that key already exists');
      }
      throw e;
    }
  }

  async updateFlag(actor: SessionUser, key: string, enabled: boolean | undefined, description: string | undefined, req?: AuditRequest) {
    const flag = await this.prisma.featureFlag.findUnique({ where: { key } });
    if (!flag) throw new NotFoundException('Feature flag not found');
    const next = { enabled, description: description === undefined ? undefined : description.trim() || null };
    const updated = await this.prisma.featureFlag.update({ where: { key }, data: { ...next, updatedById: actor.userId } });
    await this.log(actor, 'dev.feature_flag.toggle', 'feature_flag', key, diff(flag as unknown as Record<string, unknown>, next) as Prisma.InputJsonValue, req);
    return updated;
  }

  /* -------------------------------------------------------- maintenance */

  async setMaintenance(actor: SessionUser, enabled: boolean, message: string | undefined, req?: AuditRequest) {
    const before = await this.settings.maintenance();
    const after = await this.settings.setMaintenance({ enabled, message: message ?? before.message }, actor.userId);
    await this.log(actor, 'dev.maintenance.toggle', 'setting', 'maintenance', { from: before, to: after } as unknown as Prisma.InputJsonValue, req);
    return after;
  }

  /* ------------------------------------------------------ test accounts */

  testAccounts() {
    return this.prisma.user.findMany({ where: { isTestAccount: true }, select: userSelect, orderBy: { fullName: 'asc' } });
  }

  private async tradeUnitFor(role: Role, tradeUnitId?: string | null) {
    if (role !== Role.TECHNICIAN) return null;
    if (!tradeUnitId) throw new BadRequestException('A trade unit is required for technicians');
    const unit = await this.prisma.tradeUnit.findUnique({ where: { id: tradeUnitId } });
    if (!unit) throw new NotFoundException('Trade unit not found');
    return unit.id;
  }

  private async testAccount(id: string) {
    const u = await this.prisma.user.findUnique({ where: { id } });
    // real accounts are out of reach here
    if (!u || !u.isTestAccount) throw new NotFoundException('Test account not found');
    return u;
  }

  async createTestAccount(actor: SessionUser, dto: CreateTestAccountDto, req?: AuditRequest) {
    this.assertNonProduction();
    try {
      const u = await this.prisma.user.create({
        data: {
          fullName: dto.fullName.trim(),
          email: dto.email.trim().toLowerCase(),
          passwordHash: await hashPassword(dto.password),
          role: dto.role,
          userType: dto.role === Role.REPORTER ? dto.userType?.trim() || 'student' : null,
          tradeUnitId: await this.tradeUnitFor(dto.role, dto.tradeUnitId),
          isTestAccount: true,
        },
        select: userSelect,
      });
      await this.log(actor, 'dev.test_account.create', 'user', u.id, { email: u.email, role: u.role }, req);
      return u;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('That email is already registered');
      }
      throw e;
    }
  }

  async updateTestAccount(actor: SessionUser, id: string, dto: UpdateTestAccountDto, req?: AuditRequest) {
    this.assertNonProduction();
    const u = await this.testAccount(id);
    const role = dto.role ?? u.role;
    const ending = role !== u.role || (dto.isActive === false && u.isActive) || dto.password !== undefined;
    const next = {
      fullName: dto.fullName?.trim(),
      role,
      userType: role === Role.REPORTER ? (dto.userType?.trim() ?? u.userType ?? 'student') : null,
      tradeUnitId: await this.tradeUnitFor(role, dto.tradeUnitId ?? u.tradeUnitId),
      isActive: dto.isActive,
    };
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        ...next,
        ...(dto.password ? { passwordHash: await hashPassword(dto.password) } : {}),
        ...(ending ? { tokenVersion: { increment: 1 } } : {}),
      },
      select: userSelect,
    });
    const changes = { ...diff(u as unknown as Record<string, unknown>, next), ...(dto.password ? { password: 'changed' } : {}) };
    await this.log(actor, 'dev.test_account.edit', 'user', id, changes as Prisma.InputJsonValue, req);
    return updated;
  }

  /** Deleted when nothing points at it yet; otherwise deactivated (kept for its history). */
  async deleteTestAccount(actor: SessionUser, id: string, req?: AuditRequest) {
    this.assertNonProduction();
    const u = await this.testAccount(id);
    try {
      await this.prisma.$transaction([
        this.prisma.pushDevice.deleteMany({ where: { userId: id } }),
        this.prisma.notification.deleteMany({ where: { userId: id } }),
        this.prisma.user.delete({ where: { id } }),
      ]);
      await this.log(actor, 'dev.test_account.delete', 'user', id, { email: u.email }, req);
      return { deleted: true };
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2003')) throw e;
      await this.prisma.user.update({ where: { id }, data: { isActive: false, tokenVersion: { increment: 1 } } });
      await this.log(actor, 'dev.test_account.deactivate', 'user', id, { email: u.email, reason: 'has records' }, req);
      return { deleted: false, deactivated: true };
    }
  }
}
