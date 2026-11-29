import { BadRequestException } from '@nestjs/common';
import { FormStatus, Status } from '@prisma/client';
import { ArchiveService, archiveAfterDays, formArchiveAfterDays } from './archive.service';

const DAY = 86_400_000;

function make(report: unknown, extra: Record<string, unknown> = {}) {
  const prisma = {
    report: {
      findUnique: jest.fn().mockResolvedValue(report),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      count: jest.fn().mockResolvedValue(0),
    },
    jobOrderForm: {
      findUnique: jest.fn().mockResolvedValue(null),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      count: jest.fn().mockResolvedValue(0),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
    ...extra,
  };
  return { prisma, svc: new ArchiveService(prisma as never) };
}

describe('archive', () => {
  const env = process.env.ARCHIVE_AFTER_DAYS;
  const formEnv = process.env.FORM_ARCHIVE_AFTER_DAYS;
  afterEach(() => {
    process.env.ARCHIVE_AFTER_DAYS = env;
    process.env.FORM_ARCHIVE_AFTER_DAYS = formEnv;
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
    delete process.env.ARCHIVE_AFTER_DAYS; // the default: 7 days
    const { svc, prisma } = make(null);
    prisma.$queryRaw.mockResolvedValue([{ id: 'old1' }, { id: 'old2' }]);
    const now = new Date('2026-12-01T00:00:00Z');
    await svc.sweep(now);
    // the cutoff passed to the query is 7 days before now
    const values = prisma.$queryRaw.mock.calls[0].slice(1);
    expect(values).toContainEqual(new Date(now.getTime() - 7 * DAY));
    const arg = prisma.report.updateMany.mock.calls[0][0];
    expect(arg.where.OR).toEqual([{ id: { in: ['old1', 'old2'] } }, { duplicateOfId: { in: ['old1', 'old2'] } }]);
    expect(arg.data).toEqual({ archivedAt: now, archivedById: null });
  });

  it('nothing due means nothing is changed', async () => {
    const { svc, prisma } = make(null);
    expect(await svc.sweep()).toEqual({ archived: 0 });
    expect(prisma.report.updateMany).not.toHaveBeenCalled();
  });

  it('ARCHIVE_AFTER_DAYS: default 7, 0 turns automatic archiving off', async () => {
    delete process.env.ARCHIVE_AFTER_DAYS;
    expect(archiveAfterDays()).toBe(7);
    process.env.ARCHIVE_AFTER_DAYS = 'abc';
    expect(archiveAfterDays()).toBe(7);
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

  it('archiving a report also archives its form, restoring brings the form back', async () => {
    const { svc, prisma } = make({ id: 'r1', status: Status.CLOSED, duplicateOf: null });
    prisma.report.findMany.mockResolvedValue([{ id: 'r1' }, { id: 'copy' }]);
    await svc.archive('r1', 'c1');
    expect(prisma.jobOrderForm.updateMany.mock.calls[0][0]).toMatchObject({
      where: { reportId: { in: ['r1', 'copy'] }, archivedAt: null },
      data: { archivedById: 'c1' },
    });
    await svc.restore('r1');
    const back = prisma.jobOrderForm.updateMany.mock.calls[1][0];
    expect(back.data).toMatchObject({ archivedAt: null, archivedById: null });
    expect(back.data.unarchivedAt).toBeInstanceOf(Date);
  });

  describe('Job Order Forms', () => {
    it('only accepted forms can be archived', async () => {
      const { svc, prisma } = make(null);
      prisma.jobOrderForm.findUnique.mockResolvedValue({ id: 'f1', status: FormStatus.RECEIVED });
      await expect(svc.archiveForm('f1', 'c1')).rejects.toThrow(/Only accepted forms/);
      expect(prisma.jobOrderForm.updateMany).not.toHaveBeenCalled();
    });

    it('archives an accepted form, recording who did it; restoring restarts the count', async () => {
      const { svc, prisma } = make(null);
      prisma.jobOrderForm.findUnique.mockResolvedValue({ id: 'f1', status: FormStatus.APPROVED });
      await svc.archiveForm('f1', 'c1');
      expect(prisma.jobOrderForm.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 'f1', archivedAt: null }, data: { archivedById: 'c1' } });
      await svc.restoreForm('f1');
      const back = prisma.jobOrderForm.updateMany.mock.calls[1][0];
      expect(back.data).toMatchObject({ archivedAt: null, archivedById: null });
      expect(back.data.unarchivedAt).toBeInstanceOf(Date);
    });

    it('the automatic sweep takes forms accepted more than 7 days ago', async () => {
      delete process.env.FORM_ARCHIVE_AFTER_DAYS;
      expect(formArchiveAfterDays()).toBe(7);
      const { svc, prisma } = make(null);
      const now = new Date('2026-12-01T00:00:00Z');
      await svc.sweepForms(now);
      const cutoff = new Date(now.getTime() - 7 * DAY);
      expect(prisma.jobOrderForm.updateMany.mock.calls[0][0]).toEqual({
        where: {
          status: FormStatus.APPROVED,
          archivedAt: null,
          decidedAt: { lt: cutoff },
          OR: [{ unarchivedAt: null }, { unarchivedAt: { lt: cutoff } }],
        },
        data: { archivedAt: now, archivedById: null },
      });
    });

    it('FORM_ARCHIVE_AFTER_DAYS=0 turns the automatic form archive off', async () => {
      process.env.FORM_ARCHIVE_AFTER_DAYS = '0';
      const { svc, prisma } = make(null);
      expect(await svc.sweepForms()).toEqual({ archived: 0 });
      expect(prisma.jobOrderForm.updateMany).not.toHaveBeenCalled();
    });

    it('archive all accepted takes every accepted form still in the list', async () => {
      const { svc, prisma } = make(null);
      prisma.jobOrderForm.updateMany.mockResolvedValue({ count: 4 });
      expect(await svc.archiveAllAccepted('c1')).toEqual({ archived: 4 });
      expect(prisma.jobOrderForm.updateMany.mock.calls[0][0].where).toEqual({ status: FormStatus.APPROVED, archivedAt: null });
    });
  });
});
