// Scenario tests for the coordinator workflow rules:
//   - a technician holds at most MAX_ACTIVE_JOBS active jobs
//   - opening a Submitted report puts it Under review (once)
//   - a linked report's priority cannot be changed
//   - three or more reports of one problem end up under one main report
import { BadRequestException, ConflictException } from '@nestjs/common';
import { Role, Status } from '@prisma/client';
import { MAX_ACTIVE_JOBS } from './routing/assignment-recommender';
import { TechniciansService } from './technicians/technicians.service';
import { JobOrdersService } from './job-orders/job-orders.service';
import { ReportsService } from './reports/reports.service';
import { PriorityService } from './priority/priority.service';

const TECH = { id: 'tech1', fullName: 'Plumber One', role: Role.TECHNICIAN, isActive: true };

/* ------------------------------------------------------------ job limit */

describe('technician active-job limit', () => {
  function technicians(active: number) {
    const prisma = {
      jobOrder: { count: jest.fn().mockResolvedValue(active) },
      user: { count: jest.fn().mockResolvedValue(1) },
    };
    return { svc: new TechniciansService(prisma as never), prisma };
  }

  it('counts only assigned, in-progress and delayed jobs', async () => {
    const { svc, prisma } = technicians(2);
    await svc.activeJobCount('tech1');
    expect(prisma.jobOrder.count.mock.calls[0][0].where).toEqual({
      technicianId: 'tech1',
      status: { in: [Status.ASSIGNED, Status.IN_PROGRESS, Status.DELAYED] },
    });
  });

  it(`allows a job while below ${MAX_ACTIVE_JOBS}, refuses at the limit`, async () => {
    await expect(technicians(MAX_ACTIVE_JOBS - 1).svc.assertHasRoom(TECH)).resolves.toBeUndefined();
    await expect(technicians(MAX_ACTIVE_JOBS).svc.assertHasRoom(TECH)).rejects.toThrow(
      `Plumber One already has ${MAX_ACTIVE_JOBS} active jobs`,
    );
  });

  function jobs(active: number) {
    const tx = {
      jobOrder: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({ id: 'job1' }),
        // after the move the job itself is counted
        count: jest.fn().mockResolvedValue(active + 1),
      },
      jobAssignment: { updateMany: jest.fn(), create: jest.fn() },
      statusLog: { create: jest.fn() },
    };
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(TECH), count: jest.fn().mockResolvedValue(1) },
      jobOrder: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'job1',
          jobOrderNo: 'JO-1',
          reportId: 'rep1',
          tradeUnitId: 'u1',
          status: Status.ASSIGNED,
          technicianId: null,
          technician: null,
          report: { reporterId: 'r1' },
        }),
        count: jest.fn().mockResolvedValue(active),
      },
      $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    const svc = new JobOrdersService(
      prisma as never,
      { statusChanged: jest.fn() } as never,
      {} as never,
      new TechniciansService(prisma as never),
      { emit: jest.fn() } as never,
    );
    return { svc, tx };
  }

  it('assigning a technician at the limit is refused before anything changes', async () => {
    const { svc, tx } = jobs(MAX_ACTIVE_JOBS);
    await expect(svc.assignTechnician('job1', 'coord', { technicianId: 'tech1' })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(tx.jobOrder.updateMany).not.toHaveBeenCalled();
  });

  it('assigning a technician with room works', async () => {
    const { svc, tx } = jobs(MAX_ACTIVE_JOBS - 1);
    await svc.assignTechnician('job1', 'coord', { technicianId: 'tech1' });
    expect(tx.jobOrder.updateMany).toHaveBeenCalled();
    expect(tx.jobAssignment.create).toHaveBeenCalled();
  });
});

describe('creating a job order with a technician', () => {
  function setup(activeBefore: number) {
    const tx = {
      jobOrder: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'job1', jobOrderNo: 'JO-2026-0001' }),
        // inside the transaction the new job is already counted
        count: jest.fn().mockResolvedValue(activeBefore + 1),
        findUnique: jest.fn().mockResolvedValue({ id: 'job1' }),
      },
      jobAssignment: { create: jest.fn() },
      report: { update: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      statusLog: { create: jest.fn() },
    };
    const prisma = {
      report: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'rep1',
          status: Status.UNDER_REVIEW,
          jobOrder: null,
          duplicateOfId: null,
          proposedTradeUnitId: 'u1',
          proposedTradeUnit: { id: 'u1', name: 'Plumbing' },
          reporterId: 'r1',
          jobOrderForm: { formNo: 'JOF-2026-0001', status: 'APPROVED' },
        }),
      },
      tradeUnit: { findUnique: jest.fn().mockResolvedValue({ id: 'u1', name: 'Plumbing' }) },
      user: { findUnique: jest.fn().mockResolvedValue(TECH), count: jest.fn().mockResolvedValue(1) },
      jobOrder: { count: jest.fn().mockResolvedValue(activeBefore) },
      $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    const svc = new JobOrdersService(
      prisma as never,
      { statusChanged: jest.fn() } as never,
      {} as never,
      new TechniciansService(prisma as never),
      { emit: jest.fn() } as never,
    );
    return { svc, tx };
  }

  it(`gives a technician with ${MAX_ACTIVE_JOBS - 1} jobs their ${MAX_ACTIVE_JOBS}th`, async () => {
    const { svc, tx } = setup(MAX_ACTIVE_JOBS - 1);
    // later steps (reading the result back) are not modelled; only the limit matters here
    await svc.create('coord', { reportId: 'rep1', technicianId: 'tech1' } as never).catch(() => undefined);
    expect(tx.jobAssignment.create).toHaveBeenCalled();
  });

  it(`refuses a technician who already has ${MAX_ACTIVE_JOBS}`, async () => {
    const { svc, tx } = setup(MAX_ACTIVE_JOBS);
    await expect(svc.create('coord', { reportId: 'rep1', technicianId: 'tech1' } as never)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(tx.jobOrder.create).not.toHaveBeenCalled();
  });
});

describe('the Job Order Form gates the job order', () => {
  function setup(form: object | null) {
    const prisma = {
      report: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'rep1',
          status: Status.UNDER_REVIEW,
          jobOrder: null,
          duplicateOfId: null,
          proposedTradeUnitId: 'u1',
          proposedTradeUnit: { id: 'u1', name: 'Plumbing' },
          jobOrderForm: form,
        }),
      },
      tradeUnit: { findUnique: jest.fn() },
      $transaction: jest.fn(),
    };
    const svc = new JobOrdersService(prisma as never, {} as never, {} as never, {} as never, {} as never);
    return { svc, prisma };
  }

  it('refuses while the form is only sent or received', async () => {
    for (const status of ['SUBMITTED', 'RECEIVED', 'RETURNED']) {
      const { svc, prisma } = setup({ formNo: 'JOF-2026-0061', status });
      await expect(svc.create('coord', { reportId: 'rep1' } as never)).rejects.toThrow(/Accept the reporter's Job Order Form/);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    }
  });

  it('refuses when no form was signed', async () => {
    const { svc } = setup(null);
    await expect(svc.create('coord', { reportId: 'rep1' } as never)).rejects.toThrow(/has not signed a Job Order Form/);
  });
});

/* ------------------------------------------------------------ lists */

/* ------------------------------------------------------------ under review */

describe('opening a report puts it Under review', () => {
  function setup(report: object, updated = 1) {
    const tx = {
      report: {
        updateMany: jest.fn().mockResolvedValue({ count: updated }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      statusLog: { create: jest.fn() },
    };
    const prisma = {
      report: { findUnique: jest.fn().mockResolvedValue(report) },
      $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    const events = { statusChanged: jest.fn() };
    const notifications = { emit: jest.fn() };
    const svc = new ReportsService(prisma as never, events as never, {} as never, {} as never, notifications as never);
    return { svc, tx, events, notifications };
  }

  it('a Submitted report changes once, is logged, and the reporter is told', async () => {
    const { svc, tx, events, notifications } = setup({ id: 'rep1', reporterId: 'r1', duplicateOfId: null });
    expect(await svc.startReview('rep1', 'coord')).toEqual({ changed: true });
    expect(tx.report.updateMany.mock.calls[0][0]).toEqual({
      where: { id: 'rep1', status: Status.SUBMITTED, jobOrder: null },
      data: { status: Status.UNDER_REVIEW },
    });
    expect(tx.statusLog.create.mock.calls[0][0].data).toMatchObject({
      oldStatus: Status.SUBMITTED,
      newStatus: Status.UNDER_REVIEW,
    });
    expect(events.statusChanged.mock.calls[0][1]).toContain('r1');
    expect(notifications.emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'report.routed' }));
  });

  it('opening it again (already Under review) changes and logs nothing', async () => {
    const { svc, tx, notifications } = setup({ id: 'rep1', reporterId: 'r1', duplicateOfId: null }, 0);
    expect(await svc.startReview('rep1', 'coord')).toEqual({ changed: false });
    expect(tx.statusLog.create).not.toHaveBeenCalled();
    expect(notifications.emit).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------ priority */

/* ------------------------------------------------------------ detection */

/* ------------------------------------------------------------ three reports */

