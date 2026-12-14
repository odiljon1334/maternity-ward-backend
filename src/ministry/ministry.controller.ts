import {
  Controller,
  Get,
  Param,
  Query,
  UseGuards,
  ParseIntPipe,
  DefaultValuePipe,
  Res,
  BadRequestException,
} from '@nestjs/common';
import { Response } from 'express';
import { UserRole } from '@prisma/client';

import {
  MINISTRY_EXPORT_TYPES,
  MinistryExportType,
  MinistryService,
} from './ministry.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';

function sendXlsx(res: Response, f: { buffer: unknown; filename: string }) {
  res.set({
    'Content-Type':
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="${f.filename}"`,
  });
  res.send(f.buffer);
}

function checkMonth(m: number) {
  if (m < 1 || m > 12)
    throw new BadRequestException("month 1–12 bo'lishi kerak");
  return m;
}

/** Faqat SUPER_ADMIN va MINISTRY roli kirishi mumkin */
const MINISTRY_ROLES = [UserRole.SUPER_ADMIN, UserRole.MINISTRY];

@Controller('ministry')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...MINISTRY_ROLES)
export class MinistryController {
  constructor(private readonly service: MinistryService) {}

  /**
   * GET /ministry/overview
   * Barcha kasalxonalar umumiy ko'rinishi.
   * ?date=2026-04-11  — boshqa sana uchun
   */
  @Get('overview')
  getOverview(@Query('date') date?: string) {
    return this.service.getOverview(date);
  }

  /**
   * GET /ministry/hospitals/:id/detail
   * Bitta kasalxona to'liq statistikasi.
   * ?date=2026-04-11
   */
  @Get('hospitals/:id/detail')
  getHospitalDetail(@Param('id') id: string, @Query('date') date?: string) {
    return this.service.getHospitalDetail(id, date);
  }

  /** GET /ministry/employees/:id/profile?date=YYYY-MM-DD — xodim kartasi (faqat o'qish) */
  @Get('employees/:id/profile')
  getEmployeeProfile(@Param('id') id: string, @Query('date') date?: string) {
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))
      throw new BadRequestException('date YYYY-MM-DD bo‘lishi kerak');
    return this.service.getEmployeeProfile(id, date);
  }

  /**
   * GET /ministry/payroll/export?month=12&year=2026 — barcha muassasalar maosh xulosasi (Excel)
   * GET /ministry/hospitals/:id/payroll/export?month=12&year=2026 — bitta muassasa, har bir xodim
   * Faqat o'qiydi: hisobot DBga yozmaydi.
   */
  @Get('payroll/export')
  async payrollExcel(
    @Query(
      'month',
      new DefaultValuePipe(new Date().getMonth() + 1),
      ParseIntPipe,
    )
    month: number,
    @Query('year', new DefaultValuePipe(new Date().getFullYear()), ParseIntPipe)
    year: number,
    @Res() res: Response,
  ) {
    sendXlsx(
      res,
      await this.service.exportPayrollSummaryExcel(checkMonth(month), year),
    );
  }

  @Get('hospitals/:id/payroll/export')
  async hospitalPayrollExcel(
    @Param('id') id: string,
    @Query(
      'month',
      new DefaultValuePipe(new Date().getMonth() + 1),
      ParseIntPipe,
    )
    month: number,
    @Query('year', new DefaultValuePipe(new Date().getFullYear()), ParseIntPipe)
    year: number,
    @Res() res: Response,
  ) {
    sendXlsx(
      res,
      await this.service.exportHospitalPayrollExcel(
        id,
        checkMonth(month),
        year,
      ),
    );
  }

  /**
   * GET /ministry/hospitals/:id/export?type=attendance&period=month&date=2026-12-14
   * Excel: muassasa nomi sarlavhada, pastda direktor imzosi va muhr joyi.
   * Faqat o'qiydi — vazirlik roli hech narsani o'zgartirmaydi.
   */
  @Get('hospitals/:id/export')
  async exportExcel(
    @Param('id') id: string,
    @Query('type') type: string,
    @Query('period') period: string,
    @Query('date') date: string | undefined,
    @Res() res: Response,
  ) {
    if (!MINISTRY_EXPORT_TYPES.includes(type as MinistryExportType))
      throw new BadRequestException("type noto'g'ri");
    if (period && !['week', 'month', 'year'].includes(period))
      throw new BadRequestException("period noto'g'ri");
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))
      throw new BadRequestException("date YYYY-MM-DD bo'lishi kerak");
    sendXlsx(
      res,
      await this.service.exportHospitalExcel(
        id,
        type as MinistryExportType,
        (period || 'month') as 'week' | 'month' | 'year',
        date,
      ),
    );
  }

  /**
   * GET /ministry/attendance/absent
   * Bugun kelmagan xodimlar ro'yxati.
   * ?hospitalId=xxx   — bitta kasalxona uchun filtr
   * ?date=2026-04-11
   */
  @Get('attendance/absent')
  getAbsentToday(
    @Query('hospitalId') hospitalId?: string,
    @Query('date') date?: string,
  ) {
    return this.service.getAbsentToday(hospitalId, date);
  }

  /**
   * GET /ministry/payroll/summary
   * Barcha kasalxonalar oylik maosh xulosasi.
   * ?month=4&year=2026
   */
  @Get('payroll/summary')
  getPayrollSummary(
    @Query(
      'month',
      new DefaultValuePipe(new Date().getMonth() + 1),
      ParseIntPipe,
    )
    month: number,
    @Query('year', new DefaultValuePipe(new Date().getFullYear()), ParseIntPipe)
    year: number,
  ) {
    return this.service.getPayrollSummary(month, year);
  }
}
