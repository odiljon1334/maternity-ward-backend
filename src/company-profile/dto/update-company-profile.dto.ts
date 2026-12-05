import { IsEmail, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';

export class UpdateCompanyProfileDto {
  @IsOptional() @IsString() @MaxLength(80) brandName?: string;
  @IsOptional() @IsString() @MaxLength(200) legalName?: string;
  @IsOptional() @IsString() @MaxLength(150) directorName?: string;
  @IsOptional() @Matches(/^\d{9}$|^$/, { message: "STIR 9 ta raqamdan iborat bo'lishi kerak" }) inn?: string;
  @IsOptional() @IsString() @MaxLength(150) bankName?: string;
  @IsOptional() @Matches(/^\d{20}$|^$/, { message: "Hisob raqami 20 ta raqamdan iborat bo'lishi kerak" }) bankAccount?: string;
  @IsOptional() @Matches(/^\d{5}$|^$/, { message: "MFO 5 ta raqamdan iborat bo'lishi kerak" }) mfo?: string;
  @IsOptional() @Matches(/^\d{5}$|^$/, { message: "OKED 5 ta raqamdan iborat bo'lishi kerak" }) oked?: string;
  @IsOptional() @IsString() @MaxLength(250) address?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @ValidateIf((o) => o.email !== '') @IsEmail({}, { message: "Email noto'g'ri" }) email?: string;
  @IsOptional() @IsString() @MaxLength(64) telegram?: string;
  @IsOptional() @Matches(/^[A-Z]{1,6}$/, { message: 'Prefiks 1–6 ta lotin bosh harf' }) invoicePrefix?: string;
  @IsOptional() @IsInt() @Min(1) @Max(90) invoiceDueDays?: number;
}
