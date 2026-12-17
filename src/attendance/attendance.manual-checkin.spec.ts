import { BadRequestException } from '@nestjs/common';
import { AttendanceService } from './attendance.service';

const at = (s: string) => new Date(`${s}:00+05:00`);

function setup(shift: any, existing: any) {
  const svc: any = Object.create(AttendanceService.prototype);
  svc.auditLog = { log: jest.fn() };
  svc.prisma = {
    employee: {
      findFirst: jest.fn(async () => ({ id: 'e', hospitalId: 'h' })),
    },
    schedule: {
      findUnique: jest.fn(async () => ({ id: 's', status: 'WORKING', shift })),
    },
    attendanceRecord: {
      findFirst: jest.fn(async () => existing),
      update: jest.fn(async ({ data }: any) => ({ ...existing, ...data })),
      create: jest.fn(),
    },
  };
  return svc;
}
const day = { startTime: '08:00', endTime: '17:00', isOvernight: false };
const night = { startTime: '20:00', endTime: '08:00', isOvernight: true };

describe("Kirish qaydi yo'q kunni qo'lda tuzatish", () => {
  it('INCOMPLETE yozuvni kelgan kunga aylantiradi va audit yozadi', async () => {
    const svc = setup(day, {
      id: 'r',
      status: 'INCOMPLETE',
      checkIn: null,
      checkOut: at('2026-10-12T17:00'),
    });
    const res = await svc.manualCheckIn(
      'e',
      at('2026-10-12T08:00').toISOString(),
      undefined,
      'h',
      '2026-10-12',
      'boss',
    );
    expect(res).toMatchObject({
      status: 'PRESENT',
      checkInSource: 'MANUAL',
      lateMinutes: 0,
    });
    expect(svc.auditLog.log).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'boss', action: 'MANUAL_CHECK_IN' }),
    );
  });

  it('tungi smenaga yarim tundan keyin kelganni smena kuniga yozadi', async () => {
    const svc = setup(night, {
      id: 'r',
      status: 'INCOMPLETE',
      checkIn: null,
      checkOut: at('2026-10-13T08:00'),
    });
    const res = await svc.manualCheckIn(
      'e',
      at('2026-10-13T00:30').toISOString(),
      undefined,
      'h',
      '2026-10-12',
    );
    expect(svc.prisma.attendanceRecord.findFirst).toHaveBeenCalledWith({
      where: { employeeId: 'e', workDate: at('2026-10-12T00:00') },
    });
    expect(res.status).toBe('LATE');
    expect(svc.prisma.attendanceRecord.create).not.toHaveBeenCalled();
  });

  it("boshqa kunga tegishli yoki noto'g'ri sanani rad etadi", async () => {
    for (const workDate of ['2026-10-20', '2026-10-01', 'xato']) {
      const svc = setup(day, null);
      await expect(
        svc.manualCheckIn(
          'e',
          at('2026-10-12T08:00').toISOString(),
          undefined,
          'h',
          workDate,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
  });
});
