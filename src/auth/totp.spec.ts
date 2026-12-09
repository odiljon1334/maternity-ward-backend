import {
  SecretBox,
  base32Decode,
  base32Encode,
  generateTotpSecret,
  hotp,
  otpauthUrl,
  totpStep,
  verifyTotp,
} from './totp';

// RFC 6238 ilova B: kalit "12345678901234567890" (ASCII), SHA1, 6 raqamga qisqartirilgan
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('TOTP', () => {
  it('RFC 6238 test vektorlari', () => {
    expect(RFC_SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(hotp(RFC_SECRET, totpStep(new Date(59_000)))).toBe('287082');
    expect(hotp(RFC_SECRET, totpStep(new Date(1_111_111_109_000)))).toBe(
      '081804',
    );
    expect(hotp(RFC_SECRET, totpStep(new Date(2_000_000_000_000)))).toBe(
      '279037',
    );
  });

  it('base32 ikki tomonga', () => {
    const s = generateTotpSecret();
    expect(s).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(s))).toBe(s);
  });

  it('±1 qadam qabul, qayta ishlatish rad', () => {
    const now = new Date(1_111_111_109_000);
    const step = totpStep(now);
    expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, step), now, null)).toBe(
      step,
    );
    expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, step - 1), now, null)).toBe(
      step - 1,
    );
    expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, step - 2), now, null)).toBe(
      null,
    );
    // shu qadam allaqachon ishlatilgan
    expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, step), now, step)).toBe(
      null,
    );
    expect(verifyTotp(RFC_SECRET, '12345', now, null)).toBe(null);
    expect(verifyTotp(RFC_SECRET, 'abcdef', now, null)).toBe(null);
  });

  it('otpauth URL', () => {
    expect(otpauthUrl('ABC', 'super admin')).toBe(
      'otpauth://totp/StaffPlusPRO%3Asuper%20admin?secret=ABC&issuer=StaffPlusPRO&algorithm=SHA1&digits=6&period=30',
    );
  });
});

describe('SecretBox', () => {
  const key = Buffer.alloc(32, 7).toString('base64');

  it('shifrlaydi va ochadi', () => {
    const box = new SecretBox(key);
    const sealed = box.encrypt('JBSWY3DPEHPK3PXP');
    expect(sealed).toMatch(/^v1\./);
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(box.decrypt(sealed)).toBe('JBSWY3DPEHPK3PXP');
  });

  it("o'zgartirilgan shifrni rad etadi", () => {
    const box = new SecretBox(key);
    const [v, iv, tag, data] = box.encrypt('secret').split('.');
    const flipped = (data[0] === 'A' ? 'B' : 'A') + data.slice(1);
    expect(() => box.decrypt([v, iv, tag, flipped].join('.'))).toThrow();
  });

  it("noto'g'ri kalit bilan ishga tushmaydi", () => {
    expect(() => new SecretBox(undefined)).toThrow(/TOTP_ENC_KEY/);
    expect(() => new SecretBox('qisqa')).toThrow(/TOTP_ENC_KEY/);
  });
});
