import { LeaveService } from './leave.service';

/** Xodim statusi faqat bugungi ta'tilga bog'liq; qaytarilganda xabar boradi */
function setup(leaveStatus: string) {
  const leave = {
    id: 'leave-1',
    employeeId: 'employee-1',
    hospitalId: 'hospital-1',
    type: 'VACATION',
    status: leaveStatus,
    startDate: new Date('2026-12-20T00:00:00+05:00'),
    endDate: new Date('2026-12-20T00:00:00+05:00'),
    employee: { fullName: 'Test Xodim', userId: 'user-1' },
  };
  const prisma: any = {
    leaveRequest: {
      findUnique: jest.fn().mockResolvedValue(leave),
      update: jest.fn(({ data }) => Promise.resolve({ ...leave, ...data })),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    schedule: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
    },
    employee: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
  };
  const telegram: any = { notifyLeaveRequest: jest.fn().mockResolvedValue(0) };
  const push: any = { notifyLeaveReviewed: jest.fn().mockResolvedValue(0) };
  return {
    prisma,
    telegram,
    push,
    service: new LeaveService(prisma, telegram, push),
  };
}

/** 10-dekabr kuni bugungi ta'til sharti */
const today = new Date('2026-12-10T00:00:00+05:00');
const onLeaveToday = {
  status: 'APPROVED',
  startDate: { lte: today },
  endDate: { gte: today },
};
const expectSync = (prisma: any, scope: object) => {
  expect(
    prisma.employee.updateMany.mock.calls.map(([arg]: any) => arg),
  ).toEqual([
    {
      where: {
        ...scope,
        firedAt: null,
        status: 'ACTIVE',
        leaveRequests: { some: onLeaveToday },
      },
      data: { status: 'ON_LEAVE' },
    },
    {
      where: {
        ...scope,
        firedAt: null,
        status: 'ON_LEAVE',
        leaveRequests: { none: onLeaveToday },
      },
      data: { status: 'ACTIVE' },
    },
  ]);
};

describe('LeaveService — xodim statusi', () => {
  beforeEach(() =>
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-10T09:00:00+05:00')),
  );
  afterEach(() => jest.useRealTimers());

  it("tasdiqlash statusni faqat bugungi ta'til bo'yicha o'zgartiradi", async () => {
    const { prisma, service } = setup('PENDING');
    await service.review(
      'leave-1',
      'director',
      { decision: 'APPROVED' } as any,
      'hospital-1',
    );
    expectSync(prisma, { id: 'employee-1' });
  });

  it("ta'til yakunlanmagan kuni ham cron boshlanganlarni ON_LEAVE qiladi", async () => {
    const { prisma, service } = setup('APPROVED');
    await service.completeExpiredLeaves();
    expectSync(prisma, {});
  });

  it('qaytarilganda avval so‘rov yopiladi, keyin status va xabar', async () => {
    const { prisma, telegram, push, service } = setup('APPROVED');
    await service.revokeApproval('leave-1', 'hospital-1');

    expect(prisma.leaveRequest.update.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.employee.updateMany.mock.invocationCallOrder[0],
    );
    expectSync(prisma, { id: 'employee-1' });
    expect(push.notifyLeaveReviewed).toHaveBeenCalledWith(
      'user-1',
      'REVOKED',
      'VACATION',
      'leave-1',
    );
    expect(telegram.notifyLeaveRequest).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'CANCELLED' }),
      'REVOKED',
    );
  });
});
