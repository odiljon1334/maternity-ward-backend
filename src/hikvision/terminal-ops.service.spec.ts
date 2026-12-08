import { NotFoundException } from '@nestjs/common';
import { TerminalOpsService } from './terminal-ops.service';

const T = { id: 't1', hospitalId: 'h1', devIndex: 'dev-1', name: 'Kirish' };

function setup(over: Partial<Record<string, any>> = {}) {
  const prisma: any = {
    hikTerminal: {
      findFirst: jest.fn(async ({ where }) =>
        where.hospitalId && where.hospitalId !== 'h1' ? null : T,
      ),
      update: jest.fn(async () => T),
      findMany: jest.fn(async () => []),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    hikTerminalLog: {
      create: jest.fn(async () => ({})),
      findMany: jest.fn(async () => []),
    },
    employee: {
      findUnique: jest.fn(async ({ where }) =>
        where.employeeNo === 'X' ? null : { id: `e-${where.employeeNo}` },
      ),
      findMany: jest.fn(async () => []),
    },
    attendanceEvent: { findFirst: jest.fn(async () => null) },
    ...over.prisma,
  };
  const hik: any = {
    isapi: jest.fn(),
    getTerminalStatusSnapshot: jest.fn(async () => ({ 'dev-1': 'online' })),
    listTerminalPersons: jest.fn(async () => []),
    queueDevicePerson: jest.fn(async () => ({ queued: true })),
    deletePerson: jest.fn(async () => ({})),
    ...over.hik,
  };
  const attendance: any = { processHikvisionEvent: jest.fn(async () => null) };
  const audit: any = { log: jest.fn() };
  return {
    svc: new TerminalOpsService(prisma, hik, attendance, audit),
    prisma,
    hik,
    attendance,
    audit,
  };
}

const actor = { userId: 'u1', hospitalScope: null };

describe('TerminalOpsService', () => {
  it('yordamchi admin boshqa muassasa terminalini ko‘ra olmaydi', async () => {
    const { svc } = setup();
    await expect(
      svc.logs('t1', { userId: 'u', hospitalScope: 'h2' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('backfill: faqat o‘tgan skanlar, webhookda bor bo‘lsa takrorlanmaydi, jim rejimda', async () => {
    const { svc, hik, attendance, prisma } = setup();
    hik.isapi.mockResolvedValue({
      AcsEvent: {
        responseStatusStrg: 'OK',
        InfoList: [
          {
            major: 5,
            minor: 75,
            employeeNoString: '7',
            time: new Date(Date.now() - 3600_000).toISOString(),
          },
          {
            major: 5,
            minor: 75,
            employeeNoString: '8',
            time: new Date(Date.now() - 1800_000).toISOString(),
          },
          {
            major: 5,
            minor: 76,
            employeeNoString: '9',
            time: new Date(Date.now() - 1700_000).toISOString(),
          },
          {
            major: 5,
            minor: 75,
            employeeNoString: 'X',
            time: new Date(Date.now() - 1600_000).toISOString(),
          },
        ],
      },
    });
    prisma.attendanceEvent.findFirst.mockImplementation(
      async ({ where }: any) =>
        where.employeeId === 'e-8' ? { id: 'dup' } : null,
    );
    const r = await svc.backfill(
      't1',
      new Date(Date.now() - 86_400_000),
      new Date(),
      actor,
    );
    expect(r).toMatchObject({
      found: 3,
      imported: 1,
      duplicate: 1,
      skipped: 1,
    });
    expect(attendance.processHikvisionEvent).toHaveBeenCalledTimes(1);
    expect(attendance.processHikvisionEvent.mock.calls[0][0]).toMatchObject({
      employeeNo: '7',
      deviceId: 'dev-1',
      backfill: true,
    });
  });

  it('repair extra: tizimda yo‘q raqam bevosita o‘chiriladi, ma’lum xodim navbatga', async () => {
    const { svc, hik } = setup();
    hik.listTerminalPersons.mockResolvedValue([
      { employeeNo: '100', name: 'Begona' },
      { employeeNo: '200', name: 'Bo‘shagan' },
    ]);
    const prismaEmp = (svc as any).prisma.employee;
    prismaEmp.findMany.mockResolvedValue([
      {
        id: 'f1',
        employeeNo: '200',
        fullName: 'B',
        photoUrl: '/x.jpg',
        firedAt: new Date(),
        status: 'FIRED',
        user: null,
      },
    ]);
    const r = await svc.repair('t1', 'extra', actor);
    expect(hik.deletePerson).toHaveBeenCalledWith('dev-1', '100');
    expect(hik.queueDevicePerson).toHaveBeenCalledWith('dev-1', '200');
    expect(r).toMatchObject({ total: 2, queued: 1, removed: 1, failed: [] });
  });

  it('noma’lum tuzatish turi rad etiladi', async () => {
    const { svc } = setup();
    await expect(svc.repair('t1', 'door' as any, actor)).rejects.toThrow();
  });

  it('cron: oynani atomik egallaydi va yuklaydi', async () => {
    const from = new Date(Date.now() - 3600_000),
      until = new Date(Date.now() - 600_000);
    const { svc, prisma, hik } = setup();
    prisma.hikTerminal.findMany.mockResolvedValue([
      { ...T, backfillFrom: from, backfillUntil: until },
    ]);
    hik.isapi.mockResolvedValue({
      AcsEvent: { responseStatusStrg: 'OK', InfoList: [] },
    });
    await svc.runPendingBackfills();
    expect(prisma.hikTerminal.updateMany).toHaveBeenCalledWith({
      where: { id: 't1', backfillFrom: from },
      data: { backfillFrom: null, backfillUntil: null },
    });
    expect(prisma.hikTerminalLog.create).toHaveBeenCalled();
  });
});
