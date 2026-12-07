import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, Matches } from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class UpdateProfileDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 80, { message: "Ism 1–80 belgi bo'lishi kerak" })
  fullName?: string;

  /** Bo'sh satr — telefonni olib tashlash */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^$|^\+?[0-9 ()-]{7,20}$/, { message: "Telefon raqam noto'g'ri" })
  phone?: string;
}
