import { IsString, Matches, MaxLength } from 'class-validator';

export class VerifyTotpDto {
  @IsString()
  @MaxLength(2048)
  challengeToken: string;

  @Matches(/^\d{6}$/, { message: "Kod 6 ta raqamdan iborat bo'lishi kerak" })
  code: string;
}
