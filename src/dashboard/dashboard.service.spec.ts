import { DashboardService } from './dashboard.service';

describe('DashboardService excused lateness', () => {
  it('top late reytingida faqat uzrsiz daqiqalarni hisoblaydi', async () => {
    const prisma: any = {
      attendanceRecord: {
        findMany: jest.fn().mockResolvedValue([
          {
            employeeId: 'emp-1',
            lateMinutes: 30,
            excusedLateMin: 30,
          },
          {
            employeeId: 'emp-1',
            lateMinutes: 20,
            excusedLateMin: 5,
          },
          {
            employeeId: 'emp-2',
            lateMinutes: 10,
            excusedLateMin: 0,
          },
        ]),
      },
      employee: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'emp-1', fullName: 'A Xodim', department: { name: 'A' } },
          { id: 'emp-2', fullName: 'B Xodim', department: { name: 'B' } },
        ]),
      },
    };
    const service = new DashboardService(prisma);

    const result = await service.getTopLateEmployees(5, 'hospital-1');

    expect(result).toEqual([
      {
        employeeId: 'emp-1',
        name: 'A Xodim',
        department: 'A',
        lateCount: 1,
        totalLateMin: 15,
      },
      {
        employeeId: 'emp-2',
        name: 'B Xodim',
        department: 'B',
        lateCount: 1,
        totalLateMin: 10,
      },
    ]);
  });
  it('keeps an unknown arrival out of both present and absent totals', async () => {
    const prisma: any = {
      employee: { count: jest.fn().mockResolvedValue(1) },
      attendanceRecord: {
        count: jest.fn(async ({ where }: any) =>
          where.status === 'INCOMPLETE' ? 1 : 0,
        ),
        findMany: jest.fn().mockResolvedValue([]),
      },
      payrollRecord: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { netSalary: 0 } }),
      },
      schedule: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const summary = await new DashboardService(prisma).getOverview();
    expect(summary.todayPresent).toBe(0);
    expect(summary.todayAbsent).toBe(0);
    expect(summary.todayIncomplete).toBe(1);
  });

  describe('Kelmaganlar — davomat sahifasi bilan bir xil', () => {
    const HOUR = 3_600_000;
    const sch = (
      employeeId: string,
      departmentId: string,
      startInMs: number,
    ) => ({
      employeeId,
      expectedStartAt: new Date(Date.now() + startInMs),
      shift: { startTime: '08:00', graceMinutes: 0 },
      employee: {
        departmentId,
        fullName: employeeId,
        department: { name: departmentId },
      },
    });
    // e1 smenasi boshlangan, kelmagan; e2 smenasi 1 soatdan keyin (Rejada)
    const schedules = [sch('e1', 'd1', -HOUR), sch('e2', 'd1', HOUR)];

    it("grafiksiz kelganlar kelmaganlarni 'yeb qo'ymaydi'", async () => {
      const prisma: any = {
        employee: { count: jest.fn().mockResolvedValue(10) },
        attendanceRecord: {
          // 5 kelgan, shundan 2 tasi grafiksiz (scheduleId: null)
          count: jest.fn(async ({ where }: any) =>
            where.status === 'ABSENT'
              ? 1
              : where.scheduleId === null
                ? 2
                : where.status?.in
                  ? 5
                  : 0,
          ),
          findMany: jest.fn().mockResolvedValue([]),
        },
        payrollRecord: {
          aggregate: jest.fn().mockResolvedValue({ _sum: { netSalary: 0 } }),
        },
        schedule: {
          findMany: jest.fn().mockResolvedValue(schedules),
          count: jest.fn().mockResolvedValue(6),
        },
      };
      const s = await new DashboardService(prisma).getOverview();
      expect(s.todayScheduled).toBe(6);
      expect(s.todayNoSchedule).toBe(4); // 10 xodim − 6 grafikli
      expect(s.todayNoScheduleCame).toBe(2);
      // Foiz faqat grafiklilar: 3 kelgan / (3 + 2 kelmagan) = 60%
      expect(s.attendanceRate).toBe(60);
      // 1 ta ABSENT yozuvi + 1 ta boshlangan smena (e2 — Rejada, sanalmaydi)
      expect(s.todayAbsent).toBe(2);
      expect(s.todayUpcoming).toBe(1);
      expect(s.todayPresent).toBe(5);
      expect(s.todayAttendances.map((a: any) => a.id)).toEqual(['absent-e1']);
    });

    it("bo'limlar: joriy oyda bugungi kelmaganlar ham qo'shiladi", async () => {
      const prisma: any = {
        department: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'd1',
              name: 'A',
              employees: [
                { attendances: [{ status: 'ABSENT' }, { status: 'PRESENT' }] },
              ],
            },
            {
              id: 'd2',
              name: 'B',
              employees: [{ attendances: [{ status: 'PRESENT' }] }],
            },
          ]),
        },
        schedule: { findMany: jest.fn().mockResolvedValue(schedules) },
      };
      const svc = new DashboardService(prisma);
      const now = new Date();
      const [a, b] = await svc.getDepartmentStats(
        now.getMonth() + 1,
        now.getFullYear(),
      );
      expect(a).toMatchObject({ absent: 2, present: 1 });
      expect(b).toMatchObject({ absent: 0, present: 1 });

      // O'tgan oy — bugungi holat qo'shilmaydi
      prisma.schedule.findMany.mockClear();
      const [old] = await svc.getDepartmentStats(1, 2020);
      expect(old.absent).toBe(1);
      expect(prisma.schedule.findMany).not.toHaveBeenCalled();
    });
  });
});
