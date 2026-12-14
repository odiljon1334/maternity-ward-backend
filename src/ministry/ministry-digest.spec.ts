import { buildMinistryDigest } from './ministry-digest.service';

const h = (id: string, present: number, absent: number, extra: any = {}) => ({
  id,
  name: id,
  code: id,
  address: null,
  isActive: true,
  isBlocked: false,
  totalEmployees: present + absent,
  todayPresent: present,
  todayAbsent: absent,
  todayWaiting: 0,
  todayNoSchedule: 0,
  todayIncomplete: 0,
  todayLate: 0,
  todayOnBreak: 0,
  attendanceRate:
    present + absent ? Math.round((present / (present + absent)) * 100) : 0,
  expectedMonthlySalary: 0,
  approvedMonthlySalary: 0,
  monthlyFines: 0,
  ...extra,
});

it('sends one summary plus an alert only for big-enough low-attendance hospitals', () => {
  const hospitals = [
    h('A', 90, 10), // 90% — yaxshi
    h('B', 3, 7), // 30% — ogohlantirish
    h('C', 1, 2), // 33%, lekin 3 kishi — shovqin emas
    h('D', 0, 0), // hali hech kim kelishi kerak emas
    h('E', 1, 9, { isBlocked: true }), // bloklangan
  ];
  const out = buildMinistryDigest({
    totalHospitals: 5,
    activeHospitals: 4,
    totalEmployees: 0,
    todayPresent: 95,
    todayAbsent: 28,
    todayWaiting: 4,
    todayNoSchedule: 6,
    todayIncomplete: 0,
    todayLate: 0,
    attendanceRate: 77,
    expectedMonthlySalary: 0,
    approvedMonthlySalary: 0,
    totalMonthlyFines: 0,
    hospitals,
    asOf: '',
  });
  expect(out.map((d) => d.metadata.kind)).toEqual([
    'ministry-digest',
    'ministry-alert',
  ]);
  expect(out[0].title).toBe('Kunlik davomat: 77%');
  expect(out[0].message).toContain('Eng past: B (30%), C (33%), A (90%)');
  expect(out[1].metadata.hospitalId).toBe('B');
});
