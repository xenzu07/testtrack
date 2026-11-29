import { BadRequestException } from '@nestjs/common';
import { Status } from '@prisma/client';
import { ArchiveService, archiveAfterDays } from './archive.service';

const DAY = 86_400_000;

function make(report: unknown, extra: Record<string, unknown> = {}) {
  const prisma = {
    report: {
      findUnique: jest.fn().mockResolvedValue(report),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      count: jest.fn().mockResolvedValue(0),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
    ...extra,
  };
  return { prisma, svc: new ArchiveService(prisma as never) };
}

describe('archive', () => {
  const env = process.env.ARCHIVE_AFTER_DAYS;
  afterEach(() => {
    process.env.ARCHIVE_AFTER_DAYS = env;
  });

  it('only closed reports can be archived', async () => {
    const { svc, prisma } = make({ id: 'r1', status: Status.IN_PROGRESS, duplicateOf: null });
    await expect(svc.archive('r1', 'c1')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.report.updateMany).not.toHaveBeenCalled();
  });

  it('a linked duplicate waits for its main report to close', async () => {
    const { svc, prisma } = make({ id: 'copy', status: Status.CLOSED, duplicateOf: { status: Status.IN_PROGRESS } });
    await expect(svc.archive('copy', 'c1')).rejects.toThrow(/archived with that one/);
    expect(prisma.report.updateMany).not.toHaveBeenCalled();
  });

  it('archiving a main report takes its linked duplicates along, recording who did it', async () => {
    const { svc, prisma } = make({ id: 'r1', status: Status.CLOSED, duplicateOf: null });
    await svc.archive('r1', 'c1');
    const arg = prisma.report.updateMany.mock.calls[0][0];
    expect(arg.where).toEqual({ OR: [{ id: 'r1' }, { duplicateOfId: 'r1' }], archivedAt: null });
    expect(arg.data.archivedById).toBe('c1');
    expect(arg.data.archivedAt).toBeInstanceOf(Date);
  });

  it('restoring brings the linked duplicates back too and restarts the countdown', async () => {
    const { svc, prisma } = make({ id: 'r1' });
    await svc.restore('r1');
    const arg = prisma.report.updateMany.mock.calls[0][0];
    expect(arg.where.OR).toEqual([{ id: 'r1' }, { duplicateOfId: 'r1' }]);
    expect(arg.data).toMatchObject({ archivedAt: null, archivedById: null });
    expect(arg.data.unarchivedAt).toBeInstanceOf(Date);
  });

  it('the automatic sweep archives what closed before the cutoff, with its duplicates', async () => {
    process.env.ARCHIVE_AFTER_DAYS = '14';
    const { svc, prisma } = make(null);
    prisma.$queryRaw.mockResolvedValue([{ id: 'old1' }, { id: 'old2' }]);
    const now = new Date('2026-12-01T00:00:00Z');
    await svc.sweep(now);
    // the cutoff passed to the query is 14 days before now
    const values = prisma.$queryRaw.mock.calls[0].slice(1);
    expect(values).toContainEqual(new Date(now.getTime() - 14 * DAY));
    const arg = prisma.report.updateMany.mock.calls[0][0];
    expect(arg.where.OR).toEqual([{ id: { in: ['old1', 'old2'] } }, { duplicateOfId: { in: ['old1', 'old2'] } }]);
    expect(arg.data).toEqual({ archivedAt: now, archivedById: null });
  });

  it('nothing due means nothing is changed', async () => {
    const { svc, prisma } = make(null);
    expect(await svc.sweep()).toEqual({ archived: 0 });
    expect(prisma.report.updateMany).not.toHaveBeenCalled();
  });

  it('ARCHIVE_AFTER_DAYS: default 14, 0 turns automatic archiving off', async () => {
    delete process.env.ARCHIVE_AFTER_DAYS;
    expect(archiveAfterDays()).toBe(14);
    process.env.ARCHIVE_AFTER_DAYS = 'abc';
    expect(archiveAfterDays()).toBe(14);
    process.env.ARCHIVE_AFTER_DAYS = '0';
    expect(archiveAfterDays()).toBe(0);
    const { svc, prisma } = make(null);
    expect(await svc.sweep()).toEqual({ archived: 0 });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('archive all closed takes every closed main report and its duplicates', async () => {
    const { svc, prisma } = make(null);
    prisma.report.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
    prisma.report.updateMany.mockResolvedValue({ count: 3 });
    expect(await svc.archiveAllClosed('c1')).toEqual({ archived: 3 });
    expect(prisma.report.findMany.mock.calls[0][0].where).toEqual({ status: Status.CLOSED, archivedAt: null, duplicateOfId: null });
  });
});
