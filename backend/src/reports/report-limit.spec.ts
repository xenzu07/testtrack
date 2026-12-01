// Monthly report limit: 2 reports per reporter per calendar month (campus time).
import { HttpStatus } from '@nestjs/common';
import { ReportsService } from './reports.service';
import { DEFAULT_REPORTS_PER_MONTH, allowance, limitMessage, monthWindow, reportsPerMonth } from './report-limit';

describe('monthly report limit', () => {
  const env = process.env.REPORTS_PER_MONTH;
  afterEach(() => {
    if (env === undefined) delete process.env.REPORTS_PER_MONTH;
    else process.env.REPORTS_PER_MONTH = env;
  });

  it('is 2 by default, can be changed, and 0 turns it off', () => {
    expect(DEFAULT_REPORTS_PER_MONTH).toBe(2);
    expect(reportsPerMonth(undefined)).toBe(2);
    expect(reportsPerMonth('3')).toBe(3);
    expect(reportsPerMonth('0')).toBe(0);
    expect(reportsPerMonth('abc')).toBe(2);
    expect(reportsPerMonth('-1')).toBe(2);
  });

  it('counts by calendar month in campus time (UTC+8)', () => {
    // Nov 30, 23:30 in Manila is still November
    const w = monthWindow(new Date('2026-11-30T15:30:00Z'));
    expect(w.start.toISOString()).toBe('2026-10-31T16:00:00.000Z'); // Nov 1, 00:00 Manila
    expect(w.next.toISOString()).toBe('2026-11-30T16:00:00.000Z'); // Dec 1, 00:00 Manila
    // Dec 1, 00:30 in Manila is December
    expect(monthWindow(new Date('2026-11-30T16:30:00Z')).start.toISOString()).toBe('2026-11-30T16:00:00.000Z');
    // December rolls into the next year
    expect(monthWindow(new Date('2026-12-15T00:00:00Z')).next.toISOString()).toBe('2026-12-31T16:00:00.000Z');
  });

  it('reports what is left, with a message only when nothing is', () => {
    const next = new Date('2026-12-31T16:00:00Z');
    expect(allowance(2, 0, next)).toMatchObject({ limit: 2, used: 0, remaining: 2, message: null });
    expect(allowance(2, 1, next)).toMatchObject({ remaining: 1, message: null });
    expect(allowance(2, 2, next)).toMatchObject({ remaining: 0, message: limitMessage(2, next) });
    expect(allowance(0, 5, next)).toMatchObject({ limit: null, remaining: null, message: null });
    expect(limitMessage(2, next)).toBe(
      'You have already sent 2 reports this month, the most allowed. You can send a new report from January 1. For an urgent problem, contact the GSO directly.',
    );
  });

  function setup(used: number, usedInsideTx = used) {
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      report: { count: jest.fn().mockResolvedValue(usedInsideTx), create: jest.fn().mockRejectedValue(new Error('stop here')) },
    };
    const prisma = {
      issueCategory: { findUnique: jest.fn().mockResolvedValue({ id: 'cat', name: 'Lights', severity: 2, defaultTradeUnitId: 'u' }) },
      location: { findUnique: jest.fn().mockResolvedValue({ id: 'loc', isActive: true }) },
      report: { count: jest.fn().mockResolvedValue(used), findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    const storage = { uploadImage: jest.fn().mockResolvedValue('reports/x/a.jpg'), removeQuietly: jest.fn() };
    const svc = new ReportsService(prisma as never, {} as never, storage as never, {} as never, {} as never);
    return { svc, prisma, tx, storage };
  }
  const dto = { locationId: 'loc', categoryId: 'cat', description: 'Lights are out again' } as never;

  it('refuses a third report this month with 429, before uploading the photo', async () => {
    delete process.env.REPORTS_PER_MONTH;
    const { svc, prisma, storage } = setup(2);
    const err = await svc.create('rep', dto, {} as never).catch((e) => e);
    expect(err.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(err.message).toContain('2 reports this month');
    expect(storage.uploadImage).not.toHaveBeenCalled();
    // counts this reporter's reports since the start of the month
    const where = prisma.report.count.mock.calls[0][0].where;
    expect(where.reporterId).toBe('rep');
    expect(where.createdAt.gte).toEqual(monthWindow().start);
  });

  it('checks again inside the transaction, so two quick sends cannot both pass', async () => {
    delete process.env.REPORTS_PER_MONTH;
    const { svc, tx, storage } = setup(1, 2); // the other send got in first
    const err = await svc.create('rep', dto, { buffer: Buffer.from('x') } as never).catch((e) => e);
    expect(tx.$executeRaw).toHaveBeenCalled(); // per-reporter lock
    expect(err.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(tx.report.create).not.toHaveBeenCalled();
    expect(storage.removeQuietly).toHaveBeenCalledWith('reports/x/a.jpg'); // the photo is removed again
  });

  it('lets the second report of the month through', async () => {
    delete process.env.REPORTS_PER_MONTH;
    const { svc, tx } = setup(1);
    await expect(svc.create('rep', dto, { buffer: Buffer.from('x') } as never)).rejects.toThrow('stop here');
    expect(tx.report.create).toHaveBeenCalled();
  });

  it('with the limit off there is no lock and no refusal', async () => {
    process.env.REPORTS_PER_MONTH = '0';
    const { svc, tx } = setup(9);
    await expect(svc.create('rep', dto, { buffer: Buffer.from('x') } as never)).rejects.toThrow('stop here');
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
});
