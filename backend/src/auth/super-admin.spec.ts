// Super Admin, Campus Admin and Developer: who may manage accounts, the
// safety rules, the developer tools' production limits, and the audit trail.
import 'reflect-metadata';
import { BadRequestException, ForbiddenException, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { ACCOUNT_MANAGEMENT_DENIED, P, ROLE_PERMISSIONS, can, rolesWith } from './permissions';
import { PERMISSIONS_KEY } from './roles.decorator';
import { RolesGuard } from './roles.guard';
import { AuthService } from './auth.service';
import { LoginThrottle } from './login-throttle';
import { LAST_SUPER_ADMIN, UsersService, maskEmail, maskName } from '../users/users.service';
import { UsersController } from '../users/users.controller';
import { DevService } from '../system/dev.service';
import { AuditService } from '../audit/audit.service';
import { AnalyticsController } from '../analytics/analytics.controller';
import { ArchiveController } from '../archive/archive.controller';
import { FormsController } from '../forms/forms.controller';
import { JobOrdersController } from '../job-orders/job-orders.controller';
import { ReportsController } from '../reports/reports.controller';
import { RoutingController } from '../routing/routing.controller';
import { TechniciansController } from '../technicians/technicians.controller';

const SA = { userId: 'sa1', role: Role.SUPER_ADMIN };
const CA = { userId: 'ca1', role: Role.ADMIN };
const DEV = { userId: 'dev1', role: Role.DEVELOPER };
let PASSWORD_HASH: string;
beforeAll(async () => {
  PASSWORD_HASH = await bcrypt.hash('Secret123', 4);
});

/* ------------------------------------------------------------ permissions */

describe('role permissions', () => {
  it('Campus Admin keeps GSO work and can look accounts up, but cannot change them', () => {
    expect(can(Role.ADMIN, P.GSO_MANAGE)).toBe(true);
    expect(can(Role.ADMIN, P.ACCOUNTS_VIEW)).toBe(true);
    for (const p of [P.ACCOUNTS_CREATE, P.ACCOUNTS_EDIT, P.ACCOUNTS_DEACTIVATE, P.ACCOUNTS_REACTIVATE, P.ACCOUNTS_RESET_PASSWORD, P.ACCOUNTS_ASSIGN_ROLE]) {
      expect(can(Role.ADMIN, p)).toBe(false);
    }
  });

  it('Super Admin has every Campus Admin permission and all account management', () => {
    for (const p of ROLE_PERMISSIONS.ADMIN) expect(can(Role.SUPER_ADMIN, p)).toBe(true);
    for (const p of Object.values(P).filter((x) => x.startsWith('accounts.') || x === P.SESSIONS_REVOKE)) {
      expect(can(Role.SUPER_ADMIN, p)).toBe(true);
    }
  });

  it('Developer has no GSO work and no real-account powers', () => {
    expect(can(Role.DEVELOPER, P.GSO_MANAGE)).toBe(false);
    for (const p of [P.ACCOUNTS_CREATE, P.ACCOUNTS_EDIT, P.ACCOUNTS_DEACTIVATE, P.ACCOUNTS_ASSIGN_ROLE, P.AUDIT_VIEW_ALL]) {
      expect(can(Role.DEVELOPER, p)).toBe(false);
    }
    expect(can(Role.DEVELOPER, P.DEV_TEST_ACCOUNTS_MANAGE)).toBe(true);
  });

  it('GSO notifications go to coordinators, Campus Admins and Super Admins', () => {
    expect(rolesWith(P.GSO_MANAGE).sort()).toEqual([Role.ADMIN, Role.COORDINATOR, Role.SUPER_ADMIN].sort());
  });

  // regression: every GSO route a Campus Admin could use, they still can
  it('Campus Admin can still reach every GSO route a coordinator can', () => {
    const controllers = [AnalyticsController, ArchiveController, FormsController, JobOrdersController, ReportsController, RoutingController, TechniciansController];
    const reflector = new Reflector();
    let checked = 0;
    for (const c of controllers) {
      const proto = c.prototype as unknown as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(proto)) {
        if (name === 'constructor') continue;
        const perms = reflector.getAllAndOverride<string[] | undefined>(PERMISSIONS_KEY, [proto[name] as () => void, c]);
        if (!perms) continue;
        const coordinator = perms.some((p) => can(Role.COORDINATOR, p as never));
        if (coordinator) {
          checked++;
          expect(perms.some((p) => can(Role.ADMIN, p as never))).toBe(true);
          expect(perms.some((p) => can(Role.SUPER_ADMIN, p as never))).toBe(true);
        }
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('the users routes require account permissions', () => {
    const reflector = new Reflector();
    const perms = (name: keyof UsersController) =>
      reflector.get<string[]>(PERMISSIONS_KEY, UsersController.prototype[name] as unknown as () => void);
    expect(perms('list')).toEqual([P.ACCOUNTS_VIEW]);
    expect(perms('create')).toEqual([P.ACCOUNTS_CREATE]);
    expect(perms('resetPassword')).toEqual([P.ACCOUNTS_RESET_PASSWORD]);
  });
});

/* ------------------------------------------------------------------ guard */

describe('the access guard', () => {
  function run(user: unknown, permissions: string[] | undefined, maintenance = false) {
    const audit = { log: jest.fn() };
    const settings = { maintenance: jest.fn().mockResolvedValue({ enabled: maintenance, message: 'Down for maintenance' }) };
    const reflector = { getAllAndOverride: jest.fn((key: string) => (key === PERMISSIONS_KEY ? permissions : undefined)) };
    const guard = new RolesGuard(reflector as never, audit as never, settings as never);
    const req = { user, method: 'POST', route: { path: '/users' }, headers: {} };
    const ctx = { getHandler: () => null, getClass: () => null, switchToHttp: () => ({ getRequest: () => req }) };
    return { result: guard.canActivate(ctx as never), audit };
  }

  it('a Campus Admin creating an account gets 403 with the Super Admin message, and it is logged', async () => {
    const { result, audit } = run(CA, [P.ACCOUNTS_CREATE]);
    await expect(result).rejects.toEqual(new ForbiddenException(ACCOUNT_MANAGEMENT_DENIED));
    expect(audit.log).toHaveBeenCalledWith(
      CA_ACTOR,
      expect.objectContaining({ action: 'access.denied', targetId: 'POST /users' }),
      expect.anything(),
    );
  });

  it('a Campus Admin can still list accounts; a Super Admin can create them', async () => {
    await expect(run(CA, [P.ACCOUNTS_VIEW]).result).resolves.toBe(true);
    await expect(run(SA, [P.ACCOUNTS_CREATE]).result).resolves.toBe(true);
  });

  it('maintenance mode lets through only Super Admins and Developers', async () => {
    await expect(run({ userId: 'c', role: Role.COORDINATOR }, [P.GSO_MANAGE], true).result).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(run(SA, [P.GSO_MANAGE], true).result).resolves.toBe(true);
    await expect(run(DEV, [P.DEV_HEALTH_VIEW], true).result).resolves.toBe(true);
  });

  it('an account that must change its password can do nothing else', async () => {
    await expect(run({ ...SA, mustChangePassword: true }, [P.ACCOUNTS_VIEW]).result).rejects.toBeInstanceOf(ForbiddenException);
  });
});
const CA_ACTOR = { userId: CA.userId, role: CA.role };

/* --------------------------------------------------------- account rules */

describe('account management', () => {
  function setup(users: Record<string, any>, activeSuperAdmins = 2) {
    const audit = { log: jest.fn() };
    const prisma = {
      user: {
        findUnique: jest.fn(({ where }: any) => Promise.resolve(users[where.id] ?? null)),
        findMany: jest.fn().mockResolvedValue(Object.values(users)),
        count: jest.fn().mockResolvedValue(activeSuperAdmins),
        create: jest.fn(({ data }: any) => Promise.resolve({ id: 'new', ...data })),
        update: jest.fn(({ where, data }: any) => Promise.resolve({ ...users[where.id], ...data })),
      },
      pushDevice: { deleteMany: jest.fn() },
      tradeUnit: { findUnique: jest.fn() },
    };
    return { svc: new UsersService(prisma as never, audit as unknown as AuditService), prisma, audit };
  }
  const people = () => ({
    sa1: { id: 'sa1', role: Role.SUPER_ADMIN, isActive: true, fullName: 'Ana Super', email: 'ana@x.com', passwordHash: PASSWORD_HASH },
    sa2: { id: 'sa2', role: Role.SUPER_ADMIN, isActive: true, fullName: 'Ben Super', email: 'ben@x.com', passwordHash: PASSWORD_HASH },
    rep: { id: 'rep', role: Role.REPORTER, isActive: true, fullName: 'Juan Dela Cruz', email: 'juan@x.com', userType: 'student', passwordHash: PASSWORD_HASH },
    t1: { id: 't1', role: Role.REPORTER, isActive: true, isTestAccount: true, fullName: 'Test One', email: 'test1@x.com' },
    dev1: { id: 'dev1', role: Role.DEVELOPER, isActive: true, fullName: 'Dev', email: 'dev@x.com', passwordHash: PASSWORD_HASH },
  });

  it('Super Admin creates, edits, deactivates and reactivates an account, each logged', async () => {
    const { svc, audit } = setup(people());
    await svc.create(SA, { fullName: 'New Person', email: 'n@x.com', password: 'Passw0rd1', role: Role.REPORTER });
    await svc.update(SA, 'rep', { fullName: 'Juan D. Cruz' });
    await svc.update(SA, 'rep', { isActive: false, currentPassword: 'Secret123' });
    const s2 = setup({ ...people(), rep: { ...people().rep, isActive: false } });
    await s2.svc.update(SA, 'rep', { isActive: true });
    const actions = [...audit.log.mock.calls, ...s2.audit.log.mock.calls].map((c) => c[1].action);
    expect(actions).toEqual(['account.create', 'account.edit', 'account.deactivate', 'account.reactivate']);
    // the edit records before and after
    expect(audit.log.mock.calls[1][1].changes).toEqual({ fullName: { from: 'Juan Dela Cruz', to: 'Juan D. Cruz' } });
  });

  it('a Campus Admin cannot create, edit, deactivate or reactivate (403), even calling the service directly', async () => {
    const { svc } = setup(people());
    await expect(svc.create(CA, { fullName: 'X Y', email: 'x@x.com', password: 'Passw0rd1', role: Role.REPORTER })).rejects.toThrow(ACCOUNT_MANAGEMENT_DENIED);
    await expect(svc.update(CA, 'rep', { fullName: 'Changed' })).rejects.toThrow(ACCOUNT_MANAGEMENT_DENIED);
    await expect(svc.update(CA, 'rep', { isActive: false })).rejects.toThrow(ACCOUNT_MANAGEMENT_DENIED);
    await expect(svc.resetPassword(CA, 'rep', { newPassword: 'Passw0rd1' })).rejects.toThrow(ACCOUNT_MANAGEMENT_DENIED);
  });

  it('a Super Admin cannot deactivate themselves; the last Super Admin stays', async () => {
    const { svc } = setup(people());
    await expect(svc.update(SA, 'sa1', { isActive: false, currentPassword: 'Secret123' })).rejects.toBeInstanceOf(BadRequestException);
    const last = setup(people(), 1);
    await expect(last.svc.update(SA, 'sa2', { isActive: false, currentPassword: 'Secret123' })).rejects.toThrow(LAST_SUPER_ADMIN);
    await expect(last.svc.update(SA, 'sa2', { role: Role.ADMIN, currentPassword: 'Secret123' })).rejects.toThrow(LAST_SUPER_ADMIN);
  });

  it('deactivating and making a Super Admin ask for the password again', async () => {
    const { svc } = setup(people());
    await expect(svc.update(SA, 'rep', { isActive: false })).rejects.toThrow('Enter your password');
    await expect(svc.update(SA, 'rep', { isActive: false, currentPassword: 'wrong' })).rejects.toThrow('incorrect');
    await expect(svc.create(SA, { fullName: 'Third Super', email: 's3@x.com', password: 'Passw0rd1', role: Role.SUPER_ADMIN })).rejects.toThrow('Enter your password');
    const made = await svc.create(SA, { fullName: 'Third Super', email: 's3@x.com', password: 'Passw0rd1', role: Role.SUPER_ADMIN, currentPassword: 'Secret123' });
    // a new Super Admin sets their own password first
    expect(made).toMatchObject({ role: Role.SUPER_ADMIN, mustChangePassword: true });
  });

  it('a role change or deactivation ends the sessions', async () => {
    const { svc, prisma } = setup(people());
    await svc.update(SA, 'rep', { role: Role.COORDINATOR });
    expect(prisma.user.update.mock.calls[0][0].data.tokenVersion).toEqual({ increment: 1 });
    expect(prisma.pushDevice.deleteMany).toHaveBeenCalled();
  });

  it('a Developer cannot manage real accounts or assign roles, and does not see Super Admins', async () => {
    const { svc } = setup(people());
    await expect(svc.create(DEV, { fullName: 'X Y', email: 'x@x.com', password: 'Passw0rd1', role: Role.REPORTER })).rejects.toThrow(ACCOUNT_MANAGEMENT_DENIED);
    await expect(svc.update(DEV, 'rep', { role: Role.COORDINATOR })).rejects.toThrow(ACCOUNT_MANAGEMENT_DENIED);
    const list = await svc.list(DEV);
    expect(list.some((u) => u.role === Role.SUPER_ADMIN)).toBe(false);
    // real people masked, test accounts as they are
    expect(list.find((u) => u.id === 'rep')).toMatchObject({ fullName: 'J*** D*** C***', email: 'j***@x.com' });
    expect(list.find((u) => u.id === 't1')).toMatchObject({ fullName: 'Test One' });
  });

  it('masking helpers', () => {
    expect(maskName('Maria  Clara')).toBe('M*** C***');
    expect(maskEmail('maria@cvsu.edu.ph')).toBe('m***@cvsu.edu.ph');
  });
});

/* ------------------------------------------------------------ test accounts */

describe('developer test accounts', () => {
  const env = process.env.APP_ENV;
  afterEach(() => {
    process.env.APP_ENV = env;
  });
  function setup(user: unknown = null) {
    const audit = { log: jest.fn() };
    const prisma = {
      user: {
        create: jest.fn(({ data }: any) => Promise.resolve({ id: 'tnew', ...data })),
        findUnique: jest.fn().mockResolvedValue(user),
        update: jest.fn(({ data }: any) => Promise.resolve({ id: 'x', ...data })),
      },
      tradeUnit: { findUnique: jest.fn() },
    };
    const svc = new DevService(prisma as never, audit as never, {} as never, { status: {} } as never, {} as never, {} as never, {} as never);
    return { svc, prisma, audit };
  }
  const dto = { fullName: 'Test Reporter', email: 't@x.com', password: 'Passw0rd1', role: Role.REPORTER };

  it('can be created outside production, marked as test accounts, and logged', async () => {
    process.env.APP_ENV = 'development';
    const { svc, prisma, audit } = setup();
    await svc.createTestAccount(DEV, dto);
    expect(prisma.user.create.mock.calls[0][0].data).toMatchObject({ isTestAccount: true, role: Role.REPORTER });
    expect(audit.log.mock.calls[0][1].action).toBe('dev.test_account.create');
  });

  it('are refused in production', async () => {
    process.env.APP_ENV = 'production';
    const { svc, prisma } = setup();
    await expect(svc.createTestAccount(DEV, dto)).rejects.toThrow('Not available in production.');
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('a real account cannot be edited or deleted as a test account', async () => {
    process.env.APP_ENV = 'development';
    const { svc } = setup({ id: 'rep', isTestAccount: false, role: Role.REPORTER });
    await expect(svc.updateTestAccount(DEV, 'rep', { fullName: 'Hacked' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.deleteTestAccount(DEV, 'rep')).rejects.toBeInstanceOf(NotFoundException);
  });
});

/* ----------------------------------------------------------------- sign in */

describe('signing in', () => {
  function setup(user: unknown, maintenance = false) {
    const prisma = { user: { findUnique: jest.fn().mockResolvedValue(user), update: jest.fn() } };
    const jwt = { signAsync: jest.fn().mockResolvedValue('token') };
    const settings = { maintenance: jest.fn().mockResolvedValue({ enabled: maintenance, message: 'Back soon' }) };
    return new AuthService(prisma as never, jwt as never, new LoginThrottle(), settings as never);
  }
  const user = (over: object = {}) => ({ id: 'u', email: 'u@x.com', fullName: 'U', role: Role.COORDINATOR, isActive: true, tokenVersion: 0, passwordHash: PASSWORD_HASH, mustChangePassword: false, ...over });

  it('a deactivated account with the right password is told to contact the Super Admin', async () => {
    await expect(setup(user({ isActive: false })).login('u@x.com', 'Secret123', '1.1.1.1')).rejects.toEqual(
      new UnauthorizedException('Your account has been deactivated. Please contact the Super Admin.'),
    );
    // with a wrong password nothing is revealed
    await expect(setup(user({ isActive: false })).login('u@x.com', 'nope', '1.1.1.2')).rejects.toThrow('Invalid email or password');
  });

  it('during maintenance only Super Admins and Developers can sign in', async () => {
    await expect(setup(user(), true).login('u@x.com', 'Secret123', '1.1.1.3')).rejects.toBeInstanceOf(ServiceUnavailableException);
    const res = await setup(user({ role: Role.SUPER_ADMIN, mustChangePassword: true }), true).login('u@x.com', 'Secret123', '1.1.1.4');
    expect(res.user).toMatchObject({ role: Role.SUPER_ADMIN, mustChangePassword: true });
  });
});

/* ------------------------------------------------------------------- audit */

describe('the audit log', () => {
  it('Developers see only developer (technical) entries', async () => {
    const prisma = { auditLog: { findMany: jest.fn().mockResolvedValue([]) }, user: { findMany: jest.fn().mockResolvedValue([]) } };
    const audit = new AuditService(prisma as never);
    await audit.list({ technicalOnly: true });
    expect(prisma.auditLog.findMany.mock.calls[0][0].where.action).toEqual({ startsWith: 'dev.' });
    await audit.list({ technicalOnly: true, action: 'account.deactivate' });
    expect(prisma.auditLog.findMany.mock.calls[1][0].where.action.startsWith).not.toBe('account.deactivate');
    await audit.list({ technicalOnly: false, action: 'account.' });
    expect(prisma.auditLog.findMany.mock.calls[2][0].where.action).toEqual({ startsWith: 'account.' });
  });

  it('a failed write never breaks the action being logged', async () => {
    const prisma = { auditLog: { create: jest.fn().mockRejectedValue(new Error('db down')) } };
    await expect(new AuditService(prisma as never).log({ userId: 'u', role: Role.SUPER_ADMIN }, { action: 'x' })).resolves.toBeUndefined();
  });
});
