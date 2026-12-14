import { MinistryService, splitDue } from './ministry.service';

it('does not label an unknown arrival as absence in ministry summaries', async () => {
  const p: any = {
    hospital: {
      findMany: jest
        .fn()
        .mockResolvedValue([
          { id: 'hospital-1', isActive: true, isBlocked: false },
        ]),
    },
    user: { findFirst: jest.fn().mockResolvedValue(null) },
    department: { count: jest.fn().mockResolvedValue(0) },
    hikTerminal: { count: jest.fn().mockResolvedValue(0) },
    employee: {
      count: jest.fn().mockResolvedValue(1),
      aggregate: jest.fn().mockResolvedValue({ _sum: { baseSalary: 0 } }),
    },
    attendanceRecord: {
      count: jest.fn(async ({ where }: any) =>
        where.status === 'INCOMPLETE' ? 1 : 0,
      ),
      findMany: jest.fn().mockResolvedValue([{ employeeId: 'e1' }]),
      aggregate: jest.fn().mockResolvedValue({ _max: { checkIn: null } }),
    },
    schedule: {
      findMany: jest.fn().mockResolvedValue([
        {
          employeeId: 'e1',
          status: 'WORKING',
          expectedStartAt: null,
          shift: { startTime: '08:00' },
        },
      ]),
    },
    payrollRecord: { aggregate: jest.fn().mockResolvedValue({ _sum: {} }) },
  };
  const result = await new MinistryService(p).getOverview();
  expect(result.todayPresent).toBe(0);
  expect(result.todayAbsent).toBe(0);
  expect(result.todayIncomplete).toBe(1);
});

describe('splitDue', () => {
  const day = new Date('2026-12-14T00:00:00+05:00');
  const sch = (id: string, startTime: string, status = 'WORKING') => ({
    employeeId: id,
    status,
    expectedStartAt: null,
    shift: { startTime, graceMinutes: 10 },
  });
  const list = [
    sch('a', '08:00'),
    sch('b', '06:00'),
    sch('c', '20:00'),
    sch('d', '06:00'),
    sch('e', '06:00', 'DAY_OFF'),
  ];

  it('counts not-yet-started shifts as waiting, not absent (06:54)', () => {
    const now = new Date('2026-12-14T06:54:00+05:00');
    // b keldi; d 06:00+10 daq o'tdi → kelmadi; a, c hali boshlanmagan; e dam olishda
    expect(splitDue(list, new Set(['b']), day, now)).toEqual({
      absent: 1,
      waiting: 2,
    });
  });

  it('respects grace minutes and late evening', () => {
    expect(
      splitDue(list, new Set(), day, new Date('2026-12-14T08:05:00+05:00')),
    ).toEqual({ absent: 2, waiting: 2 });
    expect(
      splitDue(list, new Set(), day, new Date('2026-12-14T21:00:00+05:00')),
    ).toEqual({ absent: 4, waiting: 0 });
  });
});
