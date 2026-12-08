import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { MailService } from '../mail/mail.service';
import { TelegramService } from '../telegram/telegram.service';
import { renderMsg } from '../telegram/i18n';

/**
 * Ushbu test HAQIQIY bazasiz ishlaydi — PrismaService xotiradagi (in-memory)
 * soxta ma'lumotlar bilan almashtiriladi. Maqsad: 1.1-band (email tasdiqlash +
 * parolni tiklash) mantig'ini bazaga ulanmasdan to'liq tekshirish.
 */

function makeFakePrisma() {
  let idCounter = 1;
  const nextId = () => `id-${idCounter++}`;

  const users: any[] = [];
  const emailOtpTokens: any[] = [];
  const passwordResetTokens: any[] = [];

  return {
    __state: { users, emailOtpTokens, passwordResetTokens },

    user: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.id) return users.find((u) => u.id === where.id) ?? null;
        if (where.username)
          return users.find((u) => u.username === where.username) ?? null;
        if (where.email)
          return users.find((u) => u.email === where.email) ?? null;
        return null;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const u = users.find((x) => x.id === where.id);
        Object.assign(u, data);
        return u;
      }),
    },

    emailOtpToken: {
      updateMany: jest.fn(async ({ where, data }: any) => {
        emailOtpTokens
          .filter(
            (t) =>
              t.userId === where.userId &&
              t.purpose === where.purpose &&
              (where.consumedAt === null ? t.consumedAt === null : true),
          )
          .forEach((t) => Object.assign(t, data));
        return { count: 0 };
      }),
      create: jest.fn(async ({ data }: any) => {
        const token = {
          id: nextId(),
          attempts: 0,
          consumedAt: null,
          createdAt: new Date(),
          ...data,
        };
        emailOtpTokens.push(token);
        return token;
      }),
      findFirst: jest.fn(async ({ where }: any) => {
        return (
          emailOtpTokens
            .filter(
              (t) =>
                t.userId === where.userId &&
                t.purpose === where.purpose &&
                t.consumedAt === null &&
                t.expiresAt >= new Date(),
            )
            .sort((a, b) => b.createdAt - a.createdAt)[0] ?? null
        );
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const t = emailOtpTokens.find((x) => x.id === where.id);
        Object.assign(t, data);
        return t;
      }),
    },

    passwordResetToken: {
      create: jest.fn(async ({ data }: any) => {
        const token = {
          id: nextId(),
          consumedAt: null,
          attempts: 0,
          createdAt: new Date(),
          ...data,
        };
        passwordResetTokens.push(token);
        return token;
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        return (
          passwordResetTokens.find((t) => t.tokenHash === where.tokenHash) ??
          null
        );
      }),
      findFirst: jest.fn(async ({ where }: any) => {
        return (
          passwordResetTokens
            .filter(
              (t) =>
                t.userId === where.userId &&
                where.channel.in.includes(t.channel) &&
                t.consumedAt === null &&
                t.expiresAt >= new Date(),
            )
            .sort((a, b) => b.createdAt - a.createdAt)[0] ?? null
        );
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const t = passwordResetTokens.find((x) => x.id === where.id);
        const { attempts, ...rest } = data;
        if (attempts?.increment)
          t.attempts = (t.attempts ?? 0) + attempts.increment;
        Object.assign(t, rest);
        return t;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const hit = passwordResetTokens.filter(
          (t) =>
            (!where.id || t.id === where.id) &&
            (!where.userId || t.userId === where.userId) &&
            (!where.channel?.in || where.channel.in.includes(t.channel)) &&
            (where.consumedAt !== null || t.consumedAt === null),
        );
        hit.forEach((t) => Object.assign(t, data));
        return { count: hit.length };
      }),
      count: jest.fn(
        async ({ where }: any) =>
          passwordResetTokens.filter(
            (t) =>
              t.userId === where.userId &&
              t.channel === where.channel &&
              t.createdAt >= where.createdAt.gte,
          ).length,
      ),
    },

    $transaction: jest.fn(async (ops: Promise<any>[]) => Promise.all(ops)),

    __addUser(u: any) {
      users.push(u);
      return u;
    },
  };
}

describe('AuthService — Email tasdiqlash va parolni tiklash (1.1-band)', () => {
  let service: AuthService;
  let prisma: ReturnType<typeof makeFakePrisma>;
  let mailService: {
    sendOtpEmail: jest.Mock;
    sendPasswordResetEmail: jest.Mock;
  };
  let telegramService: { sendToChat: jest.Mock };

  beforeEach(async () => {
    prisma = makeFakePrisma();
    mailService = {
      sendOtpEmail: jest.fn(async () => true),
      sendPasswordResetEmail: jest.fn(async () => true),
    };
    telegramService = { sendToChat: jest.fn(async () => undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: { sign: () => 'fake-jwt' } },
        { provide: AuditLogService, useValue: { log: jest.fn() } },
        { provide: MailService, useValue: mailService },
        { provide: TelegramService, useValue: telegramService },
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) =>
              key === 'FRONTEND_URL' ? 'https://clinicuk24.com' : undefined,
          },
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it("Email qo'shish → OTP → tasdiqlash → parolni tiklash (email orqali) — TO'LIQ OQIM", async () => {
    const passwordHash = await bcrypt.hash('EskiParol123', 12);
    const user = prisma.__addUser({
      id: 'user-1',
      username: 'direktor1',
      passwordHash,
      email: null,
      emailVerifiedAt: null,
      employee: { fullName: 'Test Direktor', telegramChatId: null },
    });

    // 1) Email qo'shish — OTP yuborilishi kerak
    await service.updateEmail(user.id, {
      email: 'direktor1@example.com',
    } as any);
    expect(user.email).toBe('direktor1@example.com');
    expect(user.emailVerifiedAt).toBeNull();
    expect(mailService.sendOtpEmail).toHaveBeenCalledTimes(1);
    const [, sentCode] = mailService.sendOtpEmail.mock.calls[0];

    // 2) Noto'g'ri kod — rad etilishi kerak
    await expect(
      service.verifyEmailOtp(user.id, { code: '000000' } as any),
    ).rejects.toThrow();

    // 3) To'g'ri kod — tasdiqlanishi kerak
    await service.verifyEmailOtp(user.id, { code: sentCode } as any);
    expect(user.emailVerifiedAt).toBeInstanceOf(Date);

    // 4) Parolni tiklash so'rovi — email orqali havola yuborilishi kerak
    const result = await service.forgotPassword({
      username: 'direktor1',
    } as any);
    expect((result as any).channel).toBe('EMAIL');
    expect(mailService.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    const [, resetUrl] = mailService.sendPasswordResetEmail.mock.calls[0];
    const token = new URL(resetUrl).searchParams.get('token')!;
    expect(token).toBeTruthy();

    // 5) Noto'g'ri token bilan tiklash — rad etilishi kerak
    await expect(
      service.resetPassword({
        token: 'yolgon-token',
        newPassword: 'YangiParol456',
      } as any),
    ).rejects.toThrow();

    // 6) To'g'ri token bilan yangi parol qo'yish
    await service.resetPassword({ token, newPassword: 'YangiParol456' } as any);
    expect(await bcrypt.compare('YangiParol456', user.passwordHash)).toBe(true);
    expect(await bcrypt.compare('EskiParol123', user.passwordHash)).toBe(false);

    // 7) Bir marta ishlatilgan token qayta ishlatib bo'lmaydi
    await expect(
      service.resetPassword({ token, newPassword: 'YanaBoshqa789' } as any),
    ).rejects.toThrow();
  });

  it("Email yo'q, lekin Telegram ulangan xodim — Telegram OTP orqali parolni tiklash", async () => {
    const passwordHash = await bcrypt.hash('EskiParol123', 12);
    const user = prisma.__addUser({
      id: 'user-2',
      username: 'hamshira1',
      passwordHash,
      email: null,
      emailVerifiedAt: null,
      employee: { fullName: 'Hamshira Ona', telegramChatId: '123456789' },
    });

    const result = await service.forgotPassword({
      username: 'hamshira1',
    } as any);
    expect((result as any).channel).toBe('TELEGRAM');
    expect(telegramService.sendToChat).toHaveBeenCalledTimes(1);

    const [chatId, message] = telegramService.sendToChat.mock.calls[0];
    expect(chatId).toBe('123456789');
    const code = renderMsg(message).match(/(\d{6})/)[1];

    await service.verifyResetOtp({
      username: 'hamshira1',
      code,
      newPassword: 'YangiParolTG789',
    } as any);

    expect(await bcrypt.compare('YangiParolTG789', user.passwordHash)).toBe(
      true,
    );
  });

  function addTgUser(id = 'user-tg') {
    return prisma.__addUser({
      id,
      username: `u_${id}`,
      passwordHash: 'x',
      email: null,
      emailVerifiedAt: null,
      employee: { fullName: 'TG', telegramChatId: '555' },
    });
  }
  const lastCode = () =>
    renderMsg(telegramService.sendToChat.mock.calls.at(-1)[1]).match(
      /(\d{6})/,
    )[1];

  it("OTP: 5 ta noto'g'ri urinishdan keyin kod yopiladi (to'g'ri kod ham o'tmaydi)", async () => {
    const u = addTgUser();
    await service.forgotPassword({ username: u.username } as any);
    const code = lastCode();
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) {
      await expect(
        service.verifyResetOtp({
          username: u.username,
          code: wrong,
          newPassword: 'YangiParol1',
        } as any),
      ).rejects.toThrow("Kod noto'g'ri");
    }
    await expect(
      service.verifyResetOtp({
        username: u.username,
        code: wrong,
        newPassword: 'YangiParol1',
      } as any),
    ).rejects.toThrow('Urinishlar soni tugadi');
    await expect(
      service.verifyResetOtp({
        username: u.username,
        code,
        newPassword: 'YangiParol1',
      } as any),
    ).rejects.toThrow();
    expect(u.passwordHash).toBe('x');
  });

  it('OTP: yangi kod eskisini bekor qiladi, soatiga 3 tadan ortiq kod yuborilmaydi', async () => {
    const u = addTgUser('user-rl');
    await service.forgotPassword({ username: u.username } as any);
    const first = lastCode();
    await service.forgotPassword({ username: u.username } as any);
    await service.forgotPassword({ username: u.username } as any);
    await service.forgotPassword({ username: u.username } as any); // 4-chi — yuborilmaydi
    expect(telegramService.sendToChat).toHaveBeenCalledTimes(3);
    const latest = lastCode();
    if (first !== latest) {
      await expect(
        service.verifyResetOtp({
          username: u.username,
          code: first,
          newPassword: 'YangiParol1',
        } as any),
      ).rejects.toThrow();
    }
    await service.verifyResetOtp({
      username: u.username,
      code: latest,
      newPassword: 'YangiParol1',
    } as any);
    expect(await bcrypt.compare('YangiParol1', u.passwordHash)).toBe(true);
    expect(u.credentialsChangedAt).toBeInstanceOf(Date);
    // Ishlatilgan kod qayta ishlamaydi
    await expect(
      service.verifyResetOtp({
        username: u.username,
        code: latest,
        newPassword: 'Boshqa12345',
      } as any),
    ).rejects.toThrow();
  });

  it("OTP xeshi foydalanuvchiga bog'langan — bir xil kod ikki hisobda unique xatosiz", async () => {
    const a = addTgUser('ua');
    const b = addTgUser('ub');
    const spy = jest
      .spyOn(service as any, 'generateOtp')
      .mockReturnValue('123456');
    await service.forgotPassword({ username: a.username } as any);
    await service.forgotPassword({ username: b.username } as any);
    const hashes = prisma.__state.passwordResetTokens.map(
      (t: any) => t.tokenHash,
    );
    expect(new Set(hashes).size).toBe(2);
    spy.mockRestore();
  });

  it('Na email, na Telegram — xavfsiz umumiy xabar qaytadi, xatolik tashlamaydi', async () => {
    prisma.__addUser({
      id: 'user-3',
      username: 'superadmin',
      passwordHash: 'x',
      email: null,
      emailVerifiedAt: null,
      employee: null,
    });

    const result = await service.forgotPassword({
      username: 'superadmin',
    } as any);
    expect((result as any).channel).toBeUndefined();
    expect((result as any).message).toBeTruthy();
  });

  it("Mavjud bo'lmagan username — xavfsiz umumiy xabar (hisob mavjudligini oshkor qilmaydi)", async () => {
    const result = await service.forgotPassword({
      username: 'yoq_user',
    } as any);
    expect((result as any).message).toBeTruthy();
  });

  it('Mobil parol almashtirish — xesh yangilanadi, eski tokenlar bekor, shu qurilmaga yangi token', async () => {
    prisma.__addUser({
      id: 'u-mob',
      username: 'hamshira',
      role: 'EMPLOYEE',
      status: 'ACTIVE',
      hospitalId: 'h1',
      passwordHash: await bcrypt.hash('eski-parol', 4),
    });

    const res = await service.changePasswordMobile('u-mob', {
      currentPassword: 'eski-parol',
      newPassword: 'yangi-parol',
    });

    expect(res.accessToken).toBe('fake-jwt');
    const u = prisma.__state.users.find((x) => x.id === 'u-mob');
    expect(await bcrypt.compare('yangi-parol', u.passwordHash)).toBe(true);
    expect(u.credentialsChangedAt).toBeInstanceOf(Date);
  });

  it("Mobil parol almashtirish — joriy parol noto'g'ri bo'lsa token berilmaydi", async () => {
    prisma.__addUser({
      id: 'u-mob2',
      username: 'shifokor',
      role: 'EMPLOYEE',
      status: 'ACTIVE',
      passwordHash: await bcrypt.hash('togri-parol', 4),
    });
    await expect(
      service.changePasswordMobile('u-mob2', {
        currentPassword: 'xato',
        newPassword: 'yangi-parol',
      }),
    ).rejects.toThrow("Joriy parol noto'g'ri");
  });

  it('Mobil refresh — EMPLOYEE bo‘lmagan rolga bearer token bermaydi', async () => {
    prisma.__addUser({
      id: 'u-director',
      username: 'director',
      role: 'DIRECTOR',
      status: 'ACTIVE',
      hospitalId: 'h1',
      passwordHash: 'x',
    });

    await expect(service.refreshMobileToken('u-director')).rejects.toThrow(
      'Mobil ilova hozircha faqat xodimlar uchun',
    );
  });
});

describe('AuthService — Mening hisobim (ism, telefon, navbar rasmi)', () => {
  let service: AuthService;
  let prisma: ReturnType<typeof makeFakePrisma>;

  beforeEach(async () => {
    prisma = makeFakePrisma();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: { sign: () => 'fake-jwt' } },
        { provide: AuditLogService, useValue: { log: jest.fn() } },
        { provide: MailService, useValue: {} },
        { provide: TelegramService, useValue: {} },
        { provide: ConfigService, useValue: { get: () => undefined } },
      ],
    }).compile();
    service = module.get<AuthService>(AuthService);
    prisma.__state.users.push({
      id: 'u1',
      username: 'director1',
      fullName: null,
      phone: '+998901112233',
      avatarUrl: '/uploads/avatar-old.jpg',
      employee: { photoUrl: '/uploads/turniket.jpg' },
    });
  });

  it("ism saqlanadi, bo'sh telefon null bo'ladi", async () => {
    await service.updateProfile('u1', { fullName: 'Aziz Karimov', phone: '' });
    const u = prisma.__state.users[0];
    expect(u.fullName).toBe('Aziz Karimov');
    expect(u.phone).toBeNull();
  });

  it("berilmagan maydon o'zgarmaydi", async () => {
    await service.updateProfile('u1', { fullName: 'Aziz' });
    expect(prisma.__state.users[0].phone).toBe('+998901112233');
  });

  it('rasmni olib tashlash turniket rasmiga tegmaydi', async () => {
    await service.removeAvatar('u1');
    const u = prisma.__state.users[0];
    expect(u.avatarUrl).toBeNull();
    expect(u.employee.photoUrl).toBe('/uploads/turniket.jpg');
  });
});
