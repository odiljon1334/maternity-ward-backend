import { SchedulesService } from './schedules.service';

/** Oldin qo'yilgan kelgusi kun o'zgarsa xodim xabar oladi */
function setup(date: string) {
  const entry = {
    id: 'sch-1',
    employeeId: 'e1',
    date: new Date(`${date}T00:00:00+05:00`),
    status: 'WORKING',
    shiftId: 's1',
    note: null,
    sourcePlanId: null,
    employee: { hospitalId: 'h1' },
  };
  const prisma: any = {
    schedule: {
      findFirst: jest.fn().mockResolvedValue(entry),
      update: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([entry]),
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    employee: {
      findMany: jest.fn().mockResolvedValue([{ id: 'e1', hospitalId: 'h1' }]),
      findUnique: jest.fn().mockResolvedValue({
        firedAt: null,
        userId: 'u1',
        telegramChatId: 'c1',
        telegramReminders: true,
        schedules: [{ status: 'DAY_OFF', shift: null }],
      }),
    },
  };
  const push: any = { notifyScheduleChanged: jest.fn().mockResolvedValue(0) };
  const telegram: any = { sendPersonal: jest.fn().mockResolvedValue(true) };
  return {
    push,
    telegram,
    service: new SchedulesService(prisma, push, telegram),
  };
}
const flush = () => new Promise((r) => setImmediate(r));

describe('Grafik o‘zgarishi haqida xabar', () => {
  beforeEach(() =>
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-10T09:00:00+05:00')),
  );
  afterEach(() => jest.useRealTimers());

  it('kelgusi kun dam olishga o‘zgarsa push va Telegram boradi', async () => {
    const { service, push, telegram } = setup('2026-12-12');
    await service.updateEntry('sch-1', { status: 'DAY_OFF' }, 'h1');
    await flush();
    expect(push.notifyScheduleChanged).toHaveBeenCalledWith(
      'u1',
      '12.12.2026 — dam olish kuni',
      '12.12.2026',
    );
    expect(telegram.sendPersonal).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['o‘tgan kun', '2026-12-09', { status: 'DAY_OFF' }],
    ['faqat izoh', '2026-12-12', { note: 'x' }],
    ['o‘sha qiymat', '2026-12-12', { status: 'WORKING' }],
  ])('%s — xabar yo‘q', async (_name, date, patch) => {
    const { service, push, telegram } = setup(date);
    await service.updateEntry('sch-1', patch as any, 'h1');
    await flush();
    expect(push.notifyScheduleChanged).not.toHaveBeenCalled();
    expect(telegram.sendPersonal).not.toHaveBeenCalled();
  });

  it('ommaviy saqlashda faqat o‘zgargan kun uchun bitta xabar', async () => {
    const { service, push } = setup('2026-12-12');
    await service.bulkManual(
      {
        employeeIds: ['e1'],
        entries: [
          { date: '2026-12-12', status: 'DAY_OFF' },
          { date: '2026-12-13', status: 'DAY_OFF' }, // yangi kun
        ],
      } as any,
      'h1',
    );
    await flush();
    expect(push.notifyScheduleChanged).toHaveBeenCalledTimes(1);
  });
});
