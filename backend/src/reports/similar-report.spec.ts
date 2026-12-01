// One report per problem: a new report is refused while the same kind of
// problem in the same room (building, floor, room) is still being handled.
import { ConflictException } from '@nestjs/common';
import { Status } from '@prisma/client';
import { ReportsService, SIMILAR_ONGOING } from './reports.service';

function setup(existing: { status: Status } | null) {
  const prisma = {
    issueCategory: { findUnique: jest.fn().mockResolvedValue({ id: 'cat', severity: 3, defaultTradeUnitId: 'u' }) },
    location: { findUnique: jest.fn().mockResolvedValue({ id: 'loc', isActive: true }) },
    report: {
      findFirst: jest.fn().mockResolvedValue(existing ? { id: 'old' } : null),
      count: jest.fn().mockResolvedValue(0), // within the monthly limit
    },
  };
  const storage = { uploadImage: jest.fn() };
  const svc = new ReportsService(prisma as never, {} as never, storage as never, {} as never, {} as never);
  return { svc, prisma, storage };
}

describe('similar ongoing report', () => {
  it('refuses a new report while the same problem in the same room is open, before uploading', async () => {
    const { svc, prisma, storage } = setup({ status: Status.IN_PROGRESS });
    await expect(
      svc.create('rep', { locationId: 'loc', categoryId: 'cat', description: 'Lights are out again' } as never, {} as never),
    ).rejects.toEqual(new ConflictException(SIMILAR_ONGOING));
    expect(storage.uploadImage).not.toHaveBeenCalled();
    // whoever sent it, any status but Closed/Cancelled
    expect(prisma.report.findFirst.mock.calls[0][0].where).toEqual({
      locationId: 'loc',
      categoryId: 'cat',
      status: { notIn: [Status.CLOSED, Status.CANCELLED] },
    });
  });

  it('says whether one exists', async () => {
    expect(await setup(null).svc.similarOngoing('loc', 'cat')).toBe(false);
    expect(await setup({ status: Status.SUBMITTED }).svc.similarOngoing('loc', 'cat')).toBe(true);
  });

  it('the message asks for a different issue or a later try', () => {
    expect(SIMILAR_ONGOING).toBe(
      'A similar report is already being processed. Please report a different issue or try submitting again later.',
    );
  });
});
