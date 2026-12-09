import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'crypto';
import { SecretBox } from './totp';

/** Frontend shu kod bo'yicha parol bosqichiga qaytaradi */
export const challengeExpired = () =>
  new UnauthorizedException({
    statusCode: 401,
    code: 'TOTP_CHALLENGE_EXPIRED',
    message: 'Tasdiqlash vaqti tugadi. Login va parolni qaytadan kiriting.',
  });

/** Parol to'g'ri kiritilgandan keyin kod kiritish uchun beriladigan vaqt */
const CHALLENGE_TTL = '5m';
const CHALLENGE_TYP = 'totp-challenge';

/**
 * Challenge token JWT_SECRET'dan HOSIL QILINGAN alohida kalit bilan
 * imzolanadi: JWT_SECRET bilan tekshiriladigan joylar (JwtStrategy, WS,
 * selfie middleware) uni hech qachon access token deb qabul qilmaydi.
 */
export const challengeSecret = (jwtSecret: string) =>
  createHmac('sha256', jwtSecret)
    .update('staffplus:totp-challenge')
    .digest('hex');

export function verifyChallenge(
  jwt: JwtService,
  jwtSecret: string,
  token: string,
): { sub: string; iat: number } {
  const p = jwt.verify(token, { secret: challengeSecret(jwtSecret) });
  if (p?.typ !== CHALLENGE_TYP || typeof p.sub !== 'string') {
    throw new Error('challenge emas');
  }
  return p;
}

@Injectable()
export class TotpService {
  /** TOTP_ENC_KEY yo'q yoki noto'g'ri bo'lsa ilova ishga tushmaydi */
  readonly box: SecretBox;
  private readonly jwtSecret: string;

  constructor(
    config: ConfigService,
    private readonly jwt: JwtService,
  ) {
    this.box = new SecretBox(config.get<string>('TOTP_ENC_KEY'));
    this.jwtSecret = config.get<string>('JWT_SECRET') ?? '';
    if (!this.jwtSecret) throw new Error('JWT_SECRET kerak');
  }

  signChallenge(userId: string): string {
    return this.jwt.sign(
      { sub: userId, typ: CHALLENGE_TYP },
      { secret: challengeSecret(this.jwtSecret), expiresIn: CHALLENGE_TTL },
    );
  }

  verifyChallenge(token: string): { sub: string; iat: number } {
    try {
      return verifyChallenge(this.jwt, this.jwtSecret, token);
    } catch {
      throw challengeExpired();
    }
  }
}
