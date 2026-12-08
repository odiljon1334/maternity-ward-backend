import {
  buildTimeXml,
  comparePersons,
  isapiTime,
  parseDeviceInfo,
  parseDeviceTime,
  pickPassEvents,
} from './terminal-ops.util';

describe('terminal-ops.util', () => {
  it('vaqt XML: millisekundsiz, Toshkent, POSIX teskari ishora', () => {
    const xml = buildTimeXml(new Date('2026-12-08T03:04:05.678Z'));
    expect(xml).toContain('<localTime>2026-12-08T08:04:05+05:00</localTime>');
    expect(xml).toContain('<timeZone>CST-5:00:00</timeZone>');
  });

  it('terminal vaqtini JSON va XML dan o‘qiydi', () => {
    expect(
      parseDeviceTime({
        Time: { localTime: '2026-12-08T08:00:00+05:00' },
      })?.toISOString(),
    ).toBe('2026-12-08T03:00:00.000Z');
    expect(
      parseDeviceTime(
        '<Time><localTime>2026-12-08T08:00:00</localTime></Time>',
      )?.toISOString(),
    ).toBe('2026-12-08T03:00:00.000Z');
    expect(parseDeviceTime({})).toBeNull();
  });

  it('deviceInfo JSON/XML', () => {
    expect(
      parseDeviceInfo({
        DeviceInfo: { model: 'DS-K1T671MF', serialNumber: 'S1' },
      }).model,
    ).toBe('DS-K1T671MF');
    expect(
      parseDeviceInfo(
        '<DeviceInfo><firmwareVersion>V3.7</firmwareVersion></DeviceInfo>',
      ).firmwareVersion,
    ).toBe('V3.7');
  });

  it('solishtirish: huquqsiz, yuzsiz, yo‘q (rasmli/rasmsiz), ortiqcha', () => {
    const r = comparePersons(
      [
        {
          employeeNo: '1',
          numOfFace: 1,
          doorRight: '1',
          RightPlan: [{ planTemplateNo: '1' }],
        },
        {
          employeeNo: '2',
          numOfFace: 0,
          doorRight: '1',
          RightPlan: [{ planTemplateNo: '1' }],
        },
        { employeeNo: '3', numOfFace: 1 },
        { employeeNo: '9', name: 'Begona', numOfFace: 1 },
      ],
      [
        { id: 'a', employeeNo: '1', fullName: 'A', hasPhoto: true },
        { id: 'b', employeeNo: '2', fullName: 'B', hasPhoto: true },
        { id: 'c', employeeNo: '3', fullName: 'C', hasPhoto: true },
        { id: 'd', employeeNo: '4', fullName: 'D', hasPhoto: true },
        { id: 'e', employeeNo: '5', fullName: 'E', hasPhoto: false },
      ],
      new Map([['9', 'fired-id']]),
    );
    expect(r.noface.map((x) => x.employeeNo)).toEqual(['2']);
    expect(r.rights.map((x) => x.employeeNo)).toEqual(['3']);
    expect(r.missing.map((x) => x.employeeNo)).toEqual(['4']);
    expect(r.missingNoPhoto.map((x) => x.employeeNo)).toEqual(['5']);
    expect(r.extra).toEqual([
      { employeeNo: '9', name: 'Begona', employeeId: 'fired-id' },
    ]);
  });

  it('faqat muvaffaqiyatli o‘tishlar, vaqt bo‘yicha tartibda', () => {
    const r = pickPassEvents([
      {
        major: 5,
        minor: 75,
        employeeNoString: '2',
        time: '2026-12-08T09:00:00+05:00',
      },
      {
        major: 5,
        minor: 76,
        employeeNoString: '3',
        time: '2026-12-08T08:00:00+05:00',
      },
      {
        major: 5,
        minor: 75,
        employeeNoString: '1',
        time: '2026-12-08T08:30:00+05:00',
      },
      {
        major: 3,
        minor: 75,
        employeeNoString: '4',
        time: '2026-12-08T08:30:00+05:00',
      },
      { major: 5, minor: 75, time: '2026-12-08T08:30:00+05:00' },
    ]);
    expect(r.map((e) => e.employeeNoString)).toEqual(['1', '2']);
  });

  it('ISAPI vaqt formati', () => {
    expect(isapiTime(new Date('2026-12-08T03:00:00Z'))).toBe(
      '2026-12-08T08:00:00+05:00',
    );
  });
});
