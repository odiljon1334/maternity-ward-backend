import { ConflictException, ForbiddenException } from '@nestjs/common';
import { EmployeesService } from './employees.service';

/** Ommaviy o'chirish bittalab o'chirish bilan bir xil himoyalangan. */
describe("Xodimlarni ommaviy o'chirish", () => {
  const emp = (id: string, role = 'EMPLOYEE', finalized = 0) => ({
    id,
    fullName: `Xodim ${id}`,
    userId: `u-${id}`,
    hospitalId: 'h',
    user: { role },
    _count: { payrolls: finalized },
  });

  function setup(rows: ReturnType<typeof emp>[]) {
    const model = () => ({
      deleteMany: jest.fn(),
      updateMany: jest.fn(),
    });
    const prisma: any = {
      user: model(),
      payrollRecord: model(),
      weeklyAttendanceStat: model(),
      attendanceRecord: model(),
      schedule: model(),
      telegramSubscription: model(),
      employee: { ...model(), findMany: jest.fn(async () => rows) },
      $transaction: jest.fn(),
    };
    return { prisma, svc: new EmployeesService(prisma, {} as any) };
  }

  it("tasdiqlangan oyligi bor xodim bo'lsa, hech kim o'chirilmaydi", async () => {
    const { prisma, svc } = setup([emp('1'), emp('2', 'EMPLOYEE', 3)]);
    const run = svc.bulkDelete(['1', '2'], 'h', 'DIRECTOR');
    await expect(run).rejects.toThrow(ConflictException);
    await expect(run).rejects.toThrow('Xodim 2');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("darajasi past bo'lmagan hisobni o'chirib bo'lmaydi", async () => {
    const { prisma, svc } = setup([emp('1'), emp('2', 'DIRECTOR')]);
    await expect(svc.bulkDelete(['1', '2'], 'h', 'ADMIN')).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("boshqa muassasa xodimi bo'lsa, rad etiladi", async () => {
    const { prisma, svc } = setup([emp('1')]);
    await expect(svc.bulkDelete(['1', '2'], 'h', 'DIRECTOR')).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("ruxsat bo'lsa, o'chiradi va loginlarni bloklaydi", async () => {
    const { prisma, svc } = setup([emp('1'), emp('2')]);
    await expect(svc.bulkDelete(['1', '2'], 'h', 'ADMIN')).resolves.toEqual({
      success: true,
      deleted: 2,
    });
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['u-1', 'u-2'] } },
      data: { status: 'INACTIVE' },
    });
    expect(prisma.employee.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['1', '2'] } },
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});
