import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { TotpService } from './totp.service';
import { hotp, totpStep } from './totp';
import { totpChallengeTracker } from '../common/throttle/auth-throttle';

/**
 * SUPER_ADMIN ikki bosqichli kirishi: parol → challenge (cookie yo'q) →
 * Authenticator kodi → sessiya. Boshqa rollar o'zgarmaydi.
 */
describe('AuthService — SUPER_ADMIN TOTP', () => {
  const JWT_SECRET = 'test-jwt-secret';
  const config: Record<string, string> = {
    JWT_SECRET,
    TOTP_ENC_KEY: Buffer.alloc(32, 3).toString('base64'),
  };
  const jwt = new JwtService({ secret: JWT_SECRET });
  let users: any[];
  let audit: jest.Mock;
  let totp: TotpService;
  let service: AuthService;

  const matches = (u: any, where: any): boolean =>
    Object.entries(where).every(([k, v]: [string, any]) => {
      if (k === 'OR') return v.some((w: any) => matches(u, w));
      if (v && typeof v === 'object' && 'lt' in v)
        return u[k] != null && u[k] < v.lt;
      return (u[k] ?? null) === v;
    });

  beforeEach(async () => {
    process.env.JWT_SECRET = JWT_SECRET;
    users = [
      {
        id: 'sa1',
        username: 'super',
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
        hospitalId: null,
        passwordHash: await bcrypt.hash('togri-parol', 4),
        totpSecret: null,
        totpEnabledAt: null,
        totpLastStep: null,
      },
      {
        id: 'a1',
        username: 'admin',
        role: 'ADMIN',
        status: 'ACTIVE',
        hospitalId: 'h1',
        hospital: { isBlocked: false },
        passwordHash: await bcrypt.hash('togri-parol', 4),
      },
    ];
    // Prisma kabi: har so'rov alohida nusxa qaytaradi
    const find = async ({ where }: any) => {
      const u = users.find((x) =>
        where.id ? x.id === where.id : x.username === where.username,
      );
      return u ? { ...u } : null;
    };
    const prisma: any = {
      user: {
        findUnique: jest.fn(find),
        findUniqueOrThrow: jest.fn(find),
        update: jest.fn(async () => ({})),
        updateMany: jest.fn(async ({ where, data }: any) => {
          const hit = users.filter((u) => matches(u, where));
          hit.forEach((u) => Object.assign(u, data));
          return { count: hit.length };
        }),
      },
    };
    audit = jest.fn();
    const cfg = { get: (k: string) => config[k] } as any;
    totp = new TotpService(cfg, jwt);
    service = new AuthService(
      prisma,
      jwt,
      { log: audit } as any,
      {} as any,
      {} as any,
      cfg,
      totp,
    );
  });

  const login = (username = 'super') =>
    service.login({ username, password: 'togri-parol' } as any) as Promise<any>;
  const codeFor = (r: any, offset = 0) =>
    hotp(r.totp.setup.secret, totpStep(new Date()) + offset);

  it('boshqa rollar avvalgidek darhol sessiya oladi', async () => {
    const r = await login('admin');
    expect(jwt.verify(r.accessToken).sub).toBe('a1');
    expect(r.totp).toBeUndefined();
  });

  it("birinchi login: token yo'q, QR va shifrlangan sir", async () => {
    const r = await login();
    expect(r.accessToken).toBeUndefined();
    expect(r.user).toBeUndefined();
    expect(r.totp.setup.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(r.totp.setup.qrSvg).toContain('<svg');
    expect(r.totp.setup.otpauthUrl).toContain('issuer=StaffPlusPRO');
    expect(users[0].totpSecret).toMatch(/^v1\./);
    expect(users[0].totpSecret).not.toContain(r.totp.setup.secret);
    // Ulanmaguncha qayta login o'sha sirni ko'rsatadi
    expect((await login()).totp.setup.secret).toBe(r.totp.setup.secret);
  });

  it('challenge access token sifatida ishlamaydi', async () => {
    const r = await login();
    expect(() => jwt.verify(r.totp.challengeToken)).toThrow();
  });

  it("to'g'ri kod → sessiya, ulangan deb belgilanadi, QR boshqa chiqmaydi", async () => {
    const r = await login();
    const s = await service.verifyTotp(
      r.totp.challengeToken,
      codeFor(r),
      '1.2.3.4',
    );
    expect(jwt.verify(s.accessToken).sub).toBe('sa1');
    expect(users[0].totpEnabledAt).toBeInstanceOf(Date);
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'TOTP_ENABLED' }),
    );
    const again = await login();
    expect(again.totp.setup).toBeNull();
  });

  it('bir kod ikki marta ishlamaydi', async () => {
    const r = await login();
    const code = codeFor(r);
    await service.verifyTotp(r.totp.challengeToken, code);
    const r2 = await login();
    await expect(
      service.verifyTotp(r2.totp.challengeToken, code),
    ).rejects.toThrow("Kod noto'g'ri");
  });

  it("noto'g'ri kod rad etiladi va audit'ga yoziladi", async () => {
    const r = await login();
    const bad = codeFor(r) === '000000' ? '111111' : '000000';
    await expect(
      service.verifyTotp(r.totp.challengeToken, bad),
    ).rejects.toThrow("Kod noto'g'ri");
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({ reason: 'totp_invalid' }),
      }),
    );
    expect(users[0].totpEnabledAt).toBeNull();
  });

  it('soxta yoki boshqa kalitdagi challenge rad etiladi', async () => {
    const forged = jwt.sign({ sub: 'sa1', typ: 'totp-challenge' });
    await expect(service.verifyTotp(forged, '123456')).rejects.toThrow(
      'Tasdiqlash vaqti tugadi',
    );
    await expect(service.verifyTotp('abc', '123456')).rejects.toThrow(
      'Tasdiqlash vaqti tugadi',
    );
  });

  it("challenge'dan keyin bloklangan hisob kira olmaydi", async () => {
    const r = await login();
    users[0].status = 'BLOCKED';
    await expect(
      service.verifyTotp(r.totp.challengeToken, codeFor(r)),
    ).rejects.toThrow('Tasdiqlash vaqti tugadi');
  });

  it("TOTP xizmati bo'lmasa SUPER_ADMIN kira olmaydi (yopiq holda xato)", async () => {
    const bare = new AuthService(
      { user: { findUnique: async () => users[0] } } as any,
      jwt,
      { log: jest.fn() } as any,
      {} as any,
      {} as any,
      { get: () => undefined } as any,
    );
    await expect(
      bare.login({ username: 'super', password: 'togri-parol' } as any),
    ).rejects.toThrow('Ikki bosqichli kirish sozlanmagan');
  });

  it("throttle tracker faqat haqiqiy challenge bo'yicha hisob kalitini oladi", async () => {
    const r = await login();
    expect(
      totpChallengeTracker({
        ip: '9.9.9.9',
        body: { challengeToken: r.totp.challengeToken },
      }),
    ).toBe('totp:sa1');
    const forged = jwt.sign({ sub: 'sa1', typ: 'totp-challenge' });
    expect(
      totpChallengeTracker({ ip: '9.9.9.9', body: { challengeToken: forged } }),
    ).toBe('ip:9.9.9.9');
  });
});

describe('TOTP xato matnlari', () => {
  it("muddati o'tgan challenge kodi va ruscha tarjimalar", () => {
    const { challengeExpired } = jest.requireActual('./totp.service');
    const { translateError } = jest.requireActual(
      '../common/i18n/translate-error',
    );
    expect(challengeExpired().getResponse()).toMatchObject({
      code: 'TOTP_CHALLENGE_EXPIRED',
    });
    for (const m of [
      'Tasdiqlash vaqti tugadi. Login va parolni qaytadan kiriting.',
      "Kod noto'g'ri yoki eskirgan",
      "Kod 6 ta raqamdan iborat bo'lishi kerak",
    ]) {
      expect(translateError(m, 'ru')).not.toBe(m);
    }
  });
});
