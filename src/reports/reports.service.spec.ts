import * as ExcelJS from 'exceljs';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { ReportsService } from './reports.service';

dayjs.extend(utc);
dayjs.extend(timezone);

/**
 * ReportsService.generateT13Excel uchun unit test — StaffPulse rejasi,
 * "T-13 tabelini bir tugma bilan 1C'ga uzatish" (2026-09-20).
 *
 * Bu test HAQIQIY faylni generatsiya qilib, ExcelJS bilan qayta o'qiydi va
 * kod (Я/Н/В/ОТ/Б) va soat ustunlari to'g'ri joyga to'g'ri qiymat bilan
 * yozilganini tekshiradi — chunki bu yerdagi eng xato-moyil qism aynan
 * status→kod moslashtirish va ustun indekslash mantig'i.
 */

function makeFakePrisma(
  employees: any[],
  hospital: any = null,
  carryIn: any[] = [],
) {
  return {
    employee: {
      findMany: jest.fn(async () => employees),
    },
    hospital: {
      findUnique: jest.fn(async () => hospital),
    },
    attendanceRecord: {
      findMany: jest.fn(async () => carryIn),
    },
  };
}

function makeFakeAttendanceService(byEmployeeId: Record<string, any[]>) {
  return {
    getEmployeeAttendance: jest.fn(async (employeeId: string) => ({
      records: byEmployeeId[employeeId] ?? [],
      stats: {},
    })),
  };
}

/** Toshkent vaqti bo'yicha kun boshi (Schedule.workDate kabi) */
const tashkentDay = (iso: string) => dayjs.tz(iso, 'Asia/Tashkent').toDate();
const tashkentAt = (iso: string, time: string) =>
  dayjs.tz(`${iso} ${time}`, 'Asia/Tashkent').toDate();

async function readSheet(buffer: any) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as any);
  return workbook.worksheets[0];
}

describe('ReportsService.generateT13Excel', () => {
  const YEAR = 2026;
  const MONTH = 9; // 30 kunlik oy
  const day = (d: number) => `2026-09-${String(d).padStart(2, '0')}`;
  // 1-kun ustuni = 4 (№/F.I.O/Bo'lim/Lavozim) + 1; jami ustunlar 30-kundan keyin
  const col = (d: number) => 4 + d;
  const totalsStart = 4 + 30;

  it('rasmiy kodlar: kelmagan — НН (Н emas), grafiksiz kun — В', async () => {
    const emp = {
      id: 'emp-1',
      fullName: 'Alisher Odilov',
      department: { name: 'Kardiologiya' },
      position: { name: 'Hamshira' },
    };
    const records = [
      { workDate: tashkentDay(day(1)), status: 'PRESENT', netWorkMin: 180 },
      { workDate: tashkentDay(day(2)), status: 'ABSENT', netWorkMin: 0 },
      { workDate: tashkentDay(day(3)), status: 'DAY_OFF', netWorkMin: 0 },
      { workDate: tashkentDay(day(4)), status: 'VACATION', netWorkMin: 0 },
      { workDate: tashkentDay(day(5)), status: 'SICK', netWorkMin: 0 },
      { workDate: tashkentDay(day(7)), status: 'PLANNED', netWorkMin: 0 },
    ];

    const svc = new ReportsService(
      makeFakePrisma([emp], { name: 'Test Poliklinika' }) as any,
      makeFakeAttendanceService({ 'emp-1': records }) as any,
      {} as any,
    );
    const sheet = await readSheet(
      await svc.generateT13Excel({ month: MONTH, year: YEAR, hospitalId: 'h' }),
    );
    const codeRow = sheet.getRow(6);
    const hoursRow = sheet.getRow(7);

    expect(codeRow.getCell(col(1)).value).toBe('Я');
    expect(hoursRow.getCell(col(1)).value).toBe(3);
    expect(codeRow.getCell(col(2)).value).toBe('НН');
    expect(hoursRow.getCell(col(2)).value).toBe('');
    expect(codeRow.getCell(col(3)).value).toBe('В');
    expect(codeRow.getCell(col(4)).value).toBe('ОТ');
    expect(codeRow.getCell(col(5)).value).toBe('Б');
    expect(codeRow.getCell(col(6)).value).toBe('В'); // grafik qo'yilmagan kun
    expect(codeRow.getCell(col(7)).value).toBe(''); // rejadagi (kelajak) ish kuni

    expect(sheet.getCell(4, totalsStart + 4).value).toBe("НН (yo'qlik)");
    expect(sheet.getCell(6, totalsStart + 1).value).toBe(1); // Я
    expect(sheet.getCell(6, totalsStart + 2).value).toBe(1); // ОТ
    expect(sheet.getCell(6, totalsStart + 3).value).toBe(1); // Б
    expect(sheet.getCell(6, totalsStart + 4).value).toBe(1); // НН
    expect(sheet.getCell(6, totalsStart + 5).value).toBe(3); // jami soat
  });

  it('tungi smena kunlarga bo‘linadi va tungi soatlar (Н) ko‘rsatiladi', async () => {
    const emp = {
      id: 'emp-n',
      fullName: 'Tungi Xodim',
      department: { name: 'Tug‘ruq' },
      position: { name: 'Doya' },
    };
    // 10-sana 20:00 — 11-sana 08:00, tanaffussiz 12 soat
    const records = [
      {
        workDate: tashkentDay(day(10)),
        status: 'PRESENT',
        checkIn: tashkentAt(day(10), '20:00'),
        checkOut: tashkentAt(day(11), '08:00'),
        netWorkMin: 720,
      },
    ];
    // O'tgan oyning 31-avgust 20:00 — 1-sentyabr 08:00 smenasi
    const carryIn = [
      {
        employeeId: 'emp-n',
        workDate: tashkentDay('2026-08-31'),
        status: 'PRESENT',
        checkIn: tashkentAt('2026-08-31', '20:00'),
        checkOut: tashkentAt(day(1), '08:00'),
        netWorkMin: 720,
      },
    ];
    const svc = new ReportsService(
      makeFakePrisma([emp], null, carryIn) as any,
      makeFakeAttendanceService({ 'emp-n': records }) as any,
      {} as any,
    );
    const sheet = await readSheet(
      await svc.generateT13Excel({ month: MONTH, year: YEAR }),
    );
    const codeRow = sheet.getRow(6);
    const hoursRow = sheet.getRow(7);

    // 1-sana: o'tgan oydan 8 soat, shundan 00:00–06:00 = 6 tungi
    expect(codeRow.getCell(col(1)).value).toBe('Я Н');
    expect(hoursRow.getCell(col(1)).value).toBe('8/6');
    // 10-sana: 20:00–24:00 = 4 soat, shundan 22:00–24:00 = 2 tungi
    expect(codeRow.getCell(col(10)).value).toBe('Я Н');
    expect(hoursRow.getCell(col(10)).value).toBe('4/2');
    // 11-sana: 00:00–08:00 = 8 soat, shundan 6 tungi
    expect(hoursRow.getCell(col(11)).value).toBe('8/6');

    expect(sheet.getCell(6, totalsStart + 1).value).toBe(1); // smenalar: faqat 10-sanadagi
    expect(sheet.getCell(6, totalsStart + 5).value).toBe(20); // 8 + 4 + 8
    expect(sheet.getCell(6, totalsStart + 6).value).toBe(14); // 6 + 2 + 6
  });

  it('oy ichida bo‘shagan xodim ham olinadi, ketgan kunidan keyin bo‘sh', async () => {
    const emp = {
      id: 'emp-f',
      fullName: 'Ketgan Xodim',
      department: { name: 'Bo‘lim' },
      position: { name: 'Hamshira' },
      hiredAt: tashkentDay('2025-01-01'),
      firedAt: tashkentDay(day(15)),
    };
    const prisma = makeFakePrisma([emp]);
    const svc = new ReportsService(
      prisma as any,
      makeFakeAttendanceService({}) as any,
      {} as any,
    );
    const sheet = await readSheet(
      await svc.generateT13Excel({ month: MONTH, year: YEAR }),
    );

    expect(prisma.employee.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [{ firedAt: null }, { firedAt: { gte: expect.any(Date) } }],
        }),
      }),
    );
    expect(sheet.getRow(6).getCell(col(15)).value).toBe('В');
    expect(sheet.getRow(6).getCell(col(16)).value).toBe('');
  });

  it("xodim yo'q bo'lsa — xatosiz bo'sh jadval generatsiya qiladi", async () => {
    const svc = new ReportsService(
      makeFakePrisma([]) as any,
      makeFakeAttendanceService({}) as any,
      {} as any,
    );
    const sheet = await readSheet(
      await svc.generateT13Excel({ month: MONTH, year: YEAR }),
    );
    expect(sheet).toBeDefined();
  });

  it('LATE/EARLY_LEAVE/LATE_EARLY — barchasi "Я" (ishladi) sifatida hisoblanadi', async () => {
    const emp = {
      id: 'emp-2',
      fullName: 'Malika Yusupova',
      department: { name: 'Pediatriya' },
      position: { name: 'Shifokor' },
    };
    const records = [
      { workDate: tashkentDay(day(1)), status: 'LATE', netWorkMin: 120 },
      { workDate: tashkentDay(day(2)), status: 'EARLY_LEAVE', netWorkMin: 90 },
      { workDate: tashkentDay(day(3)), status: 'LATE_EARLY', netWorkMin: 60 },
    ];
    const svc = new ReportsService(
      makeFakePrisma([emp]) as any,
      makeFakeAttendanceService({ 'emp-2': records }) as any,
      {} as any,
    );
    const sheet = await readSheet(
      await svc.generateT13Excel({ month: MONTH, year: YEAR }),
    );
    const codeRow = sheet.getRow(6);

    expect(codeRow.getCell(col(1)).value).toBe('Я');
    expect(codeRow.getCell(col(2)).value).toBe('Я');
    expect(codeRow.getCell(col(3)).value).toBe('Я');
    expect(sheet.getCell(6, totalsStart + 1).value).toBe(3);
  });
});

describe('ReportsService.generateAttendanceExcel', () => {
  it('ish kunlari kelgan va kelmagan kunlar yig‘indisiga teng bo‘ladi', async () => {
    const attendances = [
      ...Array.from({ length: 13 }, (_, index) => ({
        workDate: new Date(2026, 8, index + 1),
        status: 'PRESENT',
      })),
      { workDate: new Date(2026, 8, 14), status: 'ABSENT' },
    ];
    const employee = {
      id: 'emp-1',
      fullName: 'Test Xodim',
      department: { name: 'Test bo‘lim' },
      position: { name: 'Test lavozim' },
      attendances,
      schedules: [
        { date: new Date(2026, 8, 14), status: 'VACATION' },
        { date: new Date(2026, 8, 15), status: 'VACATION' },
        { date: new Date(2026, 8, 16), status: 'SICK' },
        { date: new Date(2026, 8, 17), status: 'DAY_OFF' },
        { date: new Date(2026, 8, 19), status: 'SICK' },
        { date: new Date(2026, 8, 20), status: 'WORKING' },
      ],
    };
    const svc = new ReportsService(
      makeFakePrisma([employee]) as any,
      makeFakeAttendanceService({}) as any,
      {} as any,
    );

    const buffer = await svc.generateAttendanceExcel({
      month: 9,
      year: 2026,
      hospitalId: 'hospital-1',
    });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);
    const row = workbook.worksheets[0].getRow(3);

    expect(row.getCell(5).value).toBe(14); // jami ish kuni
    expect(row.getCell(6).value).toBe(13); // keldi
    expect(row.getCell(7).value).toBe(1); // kelmadi

    // Davomat yozuvi grafikdan ustun; yozuv yo'q kunda grafik holati chiqadi
    const day = (d: number) => row.getCell(8 + d).value;
    expect([14, 15, 16, 17, 18, 19, 20, 26].map(day)).toEqual(
      ['—', 'ОТ', 'Б', '○', '', 'Б', '', '○'], // 19, 20, 26 — dam olish kunlari
    );
  });
});

describe('ReportsService.generatePayrollExcel', () => {
  it('payroll yozuvi hali yaratilmagan bo\u2018lsa ham oylik hisob va davomatni 0 qilmaydi', async () => {
    const employee = {
      id: 'emp-payroll-1',
      fullName: 'Dilnoza Karimova',
      baseSalary: 4_000_000,
      department: { name: 'Terapiya' },
      position: { name: 'Hamshira' },
    };
    const prisma = {
      employee: { findMany: jest.fn().mockResolvedValue([employee]) },
      payrollRecord: { findMany: jest.fn().mockResolvedValue([]) },
      attendanceRecord: {
        findMany: jest.fn().mockResolvedValue([
          {
            employeeId: employee.id,
            status: 'LATE',
            lateMinutes: 20,
            excusedLateMin: 20,
            earlyLeaveMin: 0,
            overtimeMinutes: 0,
          },
          {
            employeeId: employee.id,
            status: 'LATE_EARLY',
            lateMinutes: 10,
            excusedLateMin: 0,
            earlyLeaveMin: 15,
            overtimeMinutes: 0,
          },
          {
            employeeId: employee.id,
            status: 'PRESENT',
            lateMinutes: 0,
            excusedLateMin: 0,
            earlyLeaveMin: 0,
            overtimeMinutes: 120,
          },
        ]),
      },
    };
    const payroll = {
      calculate: jest.fn().mockResolvedValue({
        preview: {
          scheduledDays: 22,
          totalWorkDays: 20,
          totalAbsences: 2,
          totalLateMin: 10,
          totalEarlyMin: 15,
          totalOvertimeMin: 120,
          totalNetWorkMin: 9_600,
          baseSalary: 4_000_000,
          absenceDeduction: 360_000,
          lateDeduction: 0,
          earlyLeaveDeduction: 10_000,
          overtimeBonus: 150_000,
          contractualKpiBonus: 200_000,
          oneTimeAward: 100_000,
          disciplinaryFine: 0,
          otherLawfulDeduction: 50_000,
          deferredDeduction: 0,
          advancePaid: 500_000,
          advanceApplied: 500_000,
          deferredAdvance: 0,
          grossSalary: 4_080_000,
          netSalary: 3_530_000,
        },
      }),
    };
    const service = new (ReportsService as any)(
      prisma,
      makeFakeAttendanceService({}),
      payroll,
    ) as ReportsService;

    const buffer = await service.generatePayrollExcel({
      month: 9,
      year: 2026,
      hospitalId: 'hospital-1',
    });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);
    const sheet = workbook.worksheets[0];
    const headers = sheet.getRow(2);
    const row = sheet.getRow(3);

    expect(headers.getCell(5).value).toBe('Rejadagi ish kunlari');
    expect(headers.getCell(8).value).toBe('Kech qolgan kunlar');
    expect(headers.getCell(14).value).toBe('Sof ish vaqti (soat)');
    expect(row.getCell(5).value).toBe(22);
    expect(row.getCell(6).value).toBe(20);
    expect(row.getCell(7).value).toBe(2);
    expect(row.getCell(8).value).toBe(1);
    expect(row.getCell(9).value).toBe(10);
    expect(row.getCell(10).value).toBe(1);
    expect(row.getCell(12).value).toBe(1);
    expect(row.getCell(14).value).toBe(160);
    expect(row.getCell(28).value).toBe(3_530_000);
    expect(row.getCell(29).value).toBe('Hisoblanmagan (hisob)');
    expect(payroll.calculate).toHaveBeenCalledWith(
      employee.id,
      9,
      2026,
      'hospital-1',
    );
  });

  it('tasdiqlangan payroll qiymatlarini export paytida qayta hisoblamaydi', async () => {
    const employee = {
      id: 'emp-approved',
      fullName: 'Tasdiqlangan Xodim',
      baseSalary: 5_000_000,
      department: { name: 'Jarrohlik' },
      position: { name: 'Shifokor' },
    };
    const approvedRecord = {
      employeeId: employee.id,
      totalWorkDays: 21,
      totalAbsences: 1,
      totalLateMin: 5,
      totalEarlyMin: 0,
      totalOvertimeMin: 60,
      totalNetWorkMin: 10_080,
      baseSalary: 5_000_000,
      absenceDeduction: 200_000,
      lateDeduction: 0,
      earlyLeaveDeduction: 0,
      overtimeBonus: 100_000,
      manualBonus: 0,
      manualDeduction: 0,
      contractualKpiBonus: 0,
      oneTimeAward: 0,
      disciplinaryFine: 0,
      otherLawfulDeduction: 0,
      deferredDeduction: 0,
      advancePaid: 0,
      advanceApplied: 0,
      deferredAdvance: 0,
      grossSalary: 4_900_000,
      netSalary: 4_900_000,
      status: 'APPROVED',
    };
    const prisma = {
      employee: { findMany: jest.fn().mockResolvedValue([employee]) },
      payrollRecord: {
        findMany: jest.fn().mockResolvedValue([approvedRecord]),
      },
      attendanceRecord: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const payroll = { calculate: jest.fn() };
    const service = new ReportsService(
      prisma as any,
      makeFakeAttendanceService({}) as any,
      payroll as any,
    );

    const buffer = await service.generatePayrollExcel({ month: 9, year: 2026 });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);
    const row = workbook.worksheets[0].getRow(3);

    expect(row.getCell(5).value).toBe(22);
    expect(row.getCell(28).value).toBe(4_900_000);
    expect(row.getCell(29).value).toBe('Tasdiqlangan');
    expect(payroll.calculate).not.toHaveBeenCalled();
  });
});

describe('ReportsService.generateWeeklyExcel', () => {
  it('grafik bo‘lmagan ish kunlarini kelmadi deb hisoblamaydi', async () => {
    const prisma = {
      employee: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'emp-1',
            fullName: 'Test Xodim',
            department: { name: 'Test bo‘lim' },
            position: { name: 'Test lavozim' },
          },
        ]),
      },
      attendanceRecord: { findMany: jest.fn().mockResolvedValue([]) },
      schedule: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const svc = new ReportsService(prisma as any, {} as any, {} as any);

    const buffer = await svc.generateWeeklyExcel({
      weekStart: '2026-09-21',
      hospitalId: 'hospital-1',
    });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);
    const row = workbook.worksheets[0].getRow(2);

    expect(row.getCell(12).value).toBe(0); // keldi
    expect(row.getCell(13).value).toBe(0); // kelmadi
  });
});
