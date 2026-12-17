import { PayrollService } from './payroll.service';

describe('Incomplete attendance payroll guard', () => {
  const record = {
    id: 'payroll-1',
    employeeId: 'employee-1',
    month: 10,
    year: 2026,
    status: 'DRAFT',
  };
  const attendance = {
    status: 'INCOMPLETE',
    checkIn: null,
    checkOut: new Date(),
    netWorkMin: 0,
  };
  it('does not calculate money from unknown arrival times', async () => {
    const prisma: any = {
      employee: {
        findUnique: jest.fn().mockResolvedValue({ id: record.employeeId }),
      },
      attendanceRecord: { findMany: jest.fn().mockResolvedValue([attendance]) },
    };
    await expect(
      new PayrollService(prisma, {} as any).calculate(
        record.employeeId,
        10,
        2026,
      ),
    ).rejects.toThrow('kirish qaydi');
  });
  it('blocks approval of an old draft while a real scan still needs review', async () => {
    const update = jest.fn();
    const prisma: any = {
      payrollRecord: { findFirst: jest.fn().mockResolvedValue(record), update },
      attendanceRecord: { findMany: jest.fn().mockResolvedValue([attendance]) },
    };
    await expect(
      new PayrollService(prisma, {} as any).approve(record.id),
    ).rejects.toThrow('tekshirilmaguncha');
    expect(update).not.toHaveBeenCalled();
  });
  it('tells the manager who was skipped and which days to fix', async () => {
    const prisma: any = {
      employee: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: 'employee-1', userId: null, fullName: 'Test Xodim' },
          ]),
        findUnique: jest.fn().mockResolvedValue({ id: 'employee-1' }),
      },
      attendanceRecord: {
        findMany: jest.fn().mockResolvedValue([
          {
            ...attendance,
            employeeId: 'employee-1',
            workDate: new Date('2026-10-12T00:00:00+05:00'),
          },
        ]),
      },
    };
    const { results } = await new PayrollService(
      prisma,
      {} as any,
    ).generateMonthlyPayroll(10, 2026);
    expect(results).toEqual([
      expect.objectContaining({
        status: 'error',
        fullName: 'Test Xodim',
        incompleteDates: ['2026-10-12'],
      }),
    ]);
  });

  it('notifies the employee on approval, never on calculation', async () => {
    const draft = {
      id: 'payroll-1',
      employeeId: 'employee-1',
      month: 10,
      year: 2026,
      netSalary: 4500000,
      status: 'DRAFT',
    };
    const prisma: any = {
      employee: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'employee-1', fullName: 'Test Xodim' }]),
      },
      attendanceRecord: { findMany: jest.fn().mockResolvedValue([]) },
      payrollRecord: {
        findFirst: jest.fn().mockResolvedValue(draft),
        update: jest.fn().mockResolvedValue({
          ...draft,
          status: 'APPROVED',
          employee: { userId: 'user-1' },
        }),
      },
    };
    const notifyPayrollApproved = jest.fn().mockResolvedValue(undefined);
    const service = new PayrollService(prisma, {
      notifyPayrollApproved,
    } as any);
    jest.spyOn(service, 'createOrUpdate').mockResolvedValue(draft as any);

    await service.generateMonthlyPayroll(10, 2026);
    expect(notifyPayrollApproved).not.toHaveBeenCalled();

    const result = await service.approve(draft.id);
    expect(notifyPayrollApproved).toHaveBeenCalledTimes(1);
    expect(notifyPayrollApproved).toHaveBeenCalledWith(
      'user-1',
      10,
      2026,
      4500000,
    );
    expect(result).not.toHaveProperty('employee');
  });
});
