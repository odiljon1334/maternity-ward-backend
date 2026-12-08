import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { BillingInvoiceStatus } from '@prisma/client';

export class CreateBillingInvoiceDto {
  @IsUUID() hospitalId: string;

  /** "YYYY-MM"; berilmasa — keyingi to'lanmagan oy (yillikda — 12 oyi bo'sh birinchi oy) */
  @IsOptional() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Davr YYYY-MM ko\'rinishida' }) startPeriod?: string;

  @Type(() => Number) @IsInt() @Min(1) @Max(24) months: number;

  /** Bir oylik narx (so'm). Berilmasa — tarif/kelishilgan narx bo'yicha hisoblanadi */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1000) @Max(1_000_000_000) unitPrice?: number;

  @IsOptional() @IsDateString() dueDate?: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class QueryBillingInvoicesDto {
  @IsOptional() @IsIn(Object.values(BillingInvoiceStatus)) status?: BillingInvoiceStatus;
  @IsOptional() @IsUUID() hospitalId?: string;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
}

export class MarkPaidDto {
  @IsOptional() @IsDateString() paidAt?: string;
  @IsOptional() @IsString() @MaxLength(150) payerName?: string;
}

export class SetHospitalPriceDto {
  /** null — standart tarifga qaytarish */
  @ValidateIf((o) => o.customMonthlyPrice !== null)
  @Type(() => Number)
  @IsNumber()
  @Min(1000)
  @Max(1_000_000_000)
  customMonthlyPrice: number | null;
}
