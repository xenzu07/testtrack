import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Status } from '@prisma/client';
import { PersonalArchiveService, mobileArchiveAfterDays } from './personal-archive.service';

function make(over: Record<string, unknown> = {}) {
  const prisma = {
    report: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}), updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
    jobOrder: { findUnique: jest.fn() },
    jobAssignment: { count: jest.fn().mockResolvedValue(1), updateMany: jest.fn().mockResolvedValue({ count: 1 }), findMany: jest.fn() },
    $executeRaw: jest.fn().mockResolvedValue(0),
    ...over,
  };
  return { prisma, svc: new PersonalArchiveService(prisma as never) };
}

describe('personal archive (phones)', () => {
  const env = process.env.MOBILE_ARCHIVE_AFTER_DAYS;
  afterEach(() => {
    process.env.MOBILE_ARCHIVE_AFTER_DAYS = env;
  });

  it('a reporter archives their own closed report', async () => {
    const { svc, prisma } = make();
    prisma.report.findUnique.mockResolvedValue({ id: 'r1', reporterId: 'u1', status: Status.CLOSED, duplicateOf: null });
    await svc.setReport('r1', 'u1', true);
    expect(prisma.report.update.mock.calls[0][0].data.reporterArchivedAt).toBeInstanceOf(Date);
  });

  it('not someone else’s report, and not one still open', async () => {
    const { svc, prisma } = make();
    prisma.report.findUnique.mockResolvedValue({ id: 'r1', reporterId: 'other', status: Status.CLOSED, duplicateOf: null });
    await expect(svc.setReport('r1', 'u1', true)).rejects.toBeInstanceOf(ForbiddenException);
    prisma.report.findUnique.mockResolvedValue({ id: 'r1', reporterId: 'u1', status: Status.IN_PROGRESS, duplicateOf: null });
    await expect(svc.setReport('r1', 'u1', true)).rejects.toBeInstanceOf(BadRequestException);
    // a linked duplicate waits for its main report
    prisma.report.findUnique.mockResolvedValue({ id: 'r1', reporterId: 'u1', status: Status.CLOSED, duplicateOf: { status: Status.IN_PROGRESS } });
    await expect(svc.setReport('r1', 'u1', true)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.report.update).not.toHaveBeenCalled();
  });

  it('restoring clears it and restarts the count', async () => {
    const { svc, prisma } = make();
    prisma.report.findUnique.mockResolvedValue({ id: 'r1', reporterId: 'u1', status: Status.CLOSED, duplicateOf: null });
    await svc.setReport('r1', 'u1', false);
    const data = prisma.report.update.mock.calls[0][0].data;
    expect(data.reporterArchivedAt).toBeNull();
    expect(data.reporterUnarchivedAt).toBeInstanceOf(Date);
  });

  it('a technician archives a finished job, or one no longer theirs, but not one in progress', async () => {
    const { svc, prisma } = make();
    prisma.jobOrder.findUnique.mockResolvedValue({ id: 'j1', status: Status.CLOSED, technicianId: 't1' });
    await svc.setJob('j1', 't1', true);
    expect(prisma.jobAssignment.updateMany.mock.calls[0][0]).toMatchObject({ where: { jobOrderId: 'j1', technicianId: 't1' } });
    prisma.jobOrder.findUnique.mockResolvedValue({ id: 'j1', status: Status.IN_PROGRESS, technicianId: 'someone else' });
    await svc.setJob('j1', 't1', true); // declined / reassigned
    prisma.jobOrder.findUnique.mockResolvedValue({ id: 'j1', status: Status.IN_PROGRESS, technicianId: 't1' });
    await expect(svc.setJob('j1', 't1', true)).rejects.toBeInstanceOf(BadRequestException);
    prisma.jobAssignment.count.mockResolvedValue(0);
    await expect(svc.setJob('j1', 't9', true)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('automatic: default 7 days, 0 turns it off', async () => {
    delete process.env.MOBILE_ARCHIVE_AFTER_DAYS;
    expect(mobileArchiveAfterDays()).toBe(7);
    const { svc, prisma } = make();
    await svc.sweep(new Date('2026-12-01T00:00:00Z'));
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);
    const cutoff = new Date(new Date('2026-12-01T00:00:00Z').getTime() - 7 * 86_400_000);
    expect(prisma.$executeRaw.mock.calls[0].slice(1)).toContainEqual(cutoff);
    process.env.MOBILE_ARCHIVE_AFTER_DAYS = '0';
    const second = make();
    expect(await second.svc.sweep()).toEqual({ reports: 0, jobs: 0 });
    expect(second.prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('Archive all (reporter): only their own finished (closed or declined) reports among those listed', async () => {
    const { svc, prisma } = make();
    expect(await svc.archiveReports(['a', 'b'], 'u1')).toEqual({ archived: 2 });
    expect(prisma.report.updateMany.mock.calls[0][0].where).toEqual({
      id: { in: ['a', 'b'] },
      reporterId: 'u1',
      reporterArchivedAt: null,
      OR: [
        { status: Status.CANCELLED },
        { status: Status.CLOSED, duplicateOfId: null },
        { status: Status.CLOSED, duplicateOf: { status: Status.CLOSED } },
      ],
    });
  });

  it('Archive all (technician): only their offers for finished jobs or jobs no longer theirs', async () => {
    const { svc, prisma } = make();
    await svc.archiveJobs(['j1'], 't1');
    const where = prisma.jobAssignment.updateMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ jobOrderId: { in: ['j1'] }, technicianId: 't1', techArchivedAt: null });
    expect(where.OR).toHaveLength(2);
  });
});
