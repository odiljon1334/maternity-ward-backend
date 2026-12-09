import { AuthController } from './auth.controller';

describe('AuthController browser session cookie', () => {
  const originalFrontendUrl = process.env.FRONTEND_URL;

  afterEach(() => {
    if (originalFrontendUrl === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = originalFrontendUrl;
  });

  function setup(hostname: string) {
    const authService = {
      login: jest.fn().mockResolvedValue({
        accessToken: 'test-token',
        user: { id: 'user-1' },
      }),
    };
    const controller = new AuthController(authService as any);
    const req = { hostname, headers: {}, ip: '127.0.0.1' } as any;
    const res = { cookie: jest.fn(), clearCookie: jest.fn() } as any;
    return { controller, req, res };
  }

  it('API subdomenidagi login cookie asosiy saytga ham yuboriladi', async () => {
    process.env.FRONTEND_URL = 'https://clinicuk24.com';
    const { controller, req, res } = setup('api.clinicuk24.com');

    await controller.login({ username: 'user', password: 'pass' }, req, res);

    expect(res.clearCookie).toHaveBeenCalledWith(
      'access_token',
      expect.not.objectContaining({ domain: expect.any(String) }),
    );
    expect(res.cookie).toHaveBeenCalledWith(
      'access_token',
      'test-token',
      expect.objectContaining({
        domain: 'clinicuk24.com',
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
      }),
    );
  });

  it('API va frontend bitta hostda bo‘lsa cookie doirasi kengaymaydi', async () => {
    process.env.FRONTEND_URL = 'https://clinicuk24.com';
    const { controller, req, res } = setup('clinicuk24.com');

    await controller.login({ username: 'user', password: 'pass' }, req, res);

    expect(res.clearCookie).not.toHaveBeenCalled();
    expect(res.cookie).toHaveBeenCalledWith(
      'access_token',
      'test-token',
      expect.not.objectContaining({ domain: expect.any(String) }),
    );
  });

  it('logout eski va umumiy domen cookie larini o‘chiradi', () => {
    process.env.FRONTEND_URL = 'https://clinicuk24.com';
    const { controller, req, res } = setup('api.clinicuk24.com');

    controller.logout(req, res);

    expect(res.clearCookie).toHaveBeenCalledTimes(2);
    expect(res.clearCookie).toHaveBeenCalledWith(
      'access_token',
      expect.objectContaining({ domain: 'clinicuk24.com' }),
    );
  });

  it("SUPER_ADMIN: paroldan keyin cookie yo'q, faqat challenge; kod to'g'ri bo'lsa cookie", async () => {
    process.env.FRONTEND_URL = 'https://clinicuk24.com';
    const totp = { challengeToken: 'ch', setup: null };
    const authService = {
      login: jest.fn().mockResolvedValue({ totp }),
      verifyTotp: jest
        .fn()
        .mockResolvedValue({ accessToken: 'sa-token', user: { id: 'sa' } }),
    };
    const controller = new AuthController(authService as any);
    const req = {
      hostname: 'clinicuk24.com',
      headers: {},
      ip: '127.0.0.1',
    } as any;
    const res = { cookie: jest.fn(), clearCookie: jest.fn() } as any;

    expect(
      await controller.login({ username: 'super', password: 'pass' }, req, res),
    ).toEqual({ totp });
    expect(res.cookie).not.toHaveBeenCalled();

    expect(
      await controller.totp({ challengeToken: 'ch', code: '123456' }, req, res),
    ).toEqual({ user: { id: 'sa' } });
    expect(authService.verifyTotp).toHaveBeenCalledWith(
      'ch',
      '123456',
      '127.0.0.1',
    );
    expect(res.cookie).toHaveBeenCalledWith(
      'access_token',
      'sa-token',
      expect.objectContaining({ httpOnly: true }),
    );
  });

  it('SUPER_ADMIN mobil ilovaga kira olmaydi (challenge ham berilmaydi)', async () => {
    const authService = {
      login: jest
        .fn()
        .mockResolvedValue({ totp: { challengeToken: 'ch', setup: null } }),
    };
    const controller = new AuthController(authService as any);
    await expect(
      controller.mobileLogin({ username: 'super', password: 'pass' }, {
        headers: {},
        ip: '1',
      } as any),
    ).rejects.toThrow('Mobil ilova');
  });
});
