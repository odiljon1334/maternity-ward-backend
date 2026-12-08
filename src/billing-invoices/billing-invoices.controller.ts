import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { UserRole } from '@prisma/client';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuditLogService } from '../audit-log/audit-log.service';
import { BillingInvoicesService } from './billing-invoices.service';
import { CreateBillingInvoiceDto, MarkPaidDto, QueryBillingInvoicesDto, SetHospitalPriceDto } from './dto/billing-invoice.dto';

@Controller('billing-invoices')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPER_ADMIN)
export class BillingInvoicesController {
  constructor(
    private readonly svc: BillingInvoicesService,
    private readonly audit: AuditLogService,
  ) {}

  @Get()
  list(@Query() q: QueryBillingInvoicesDto) {
    return this.svc.list(q);
  }

  @Get('telegram')
  listTelegram() {
    return this.svc.listTelegram();
  }

  @Get('hospitals')
  hospitals() {
    return this.svc.hospitals();
  }

  @Patch('hospitals/:hospitalId/price')
  async setPrice(
    @Param('hospitalId', ParseUUIDPipe) hospitalId: string,
    @Body() dto: SetHospitalPriceDto,
    @CurrentUser('sub') actorId: string,
  ) {
    const res = await this.svc.setHospitalPrice(hospitalId, dto.customMonthlyPrice);
    this.audit.log({ userId: actorId, action: 'UPDATE', entity: 'Hospital', entityId: hospitalId, details: { customMonthlyPrice: dto.customMonthlyPrice } });
    return res;
  }

  @Post()
  async create(@Body() dto: CreateBillingInvoiceDto, @CurrentUser('sub') actorId: string) {
    const inv = await this.svc.create(dto, actorId);
    this.audit.log({ userId: actorId, action: 'CREATE', entity: 'BillingInvoice', entityId: inv.id, details: { number: inv.number, amount: Number(inv.amount) } });
    return inv;
  }

  @Get(':id/pdf')
  async pdf(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { buffer, filename } = await this.svc.pdf(id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${filename}"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  @Post(':id/send')
  async send(@Param('id', ParseUUIDPipe) id: string, @CurrentUser('sub') actorId: string) {
    const res = await this.svc.send(id);
    this.audit.log({ userId: actorId, action: 'UPDATE', entity: 'BillingInvoice', entityId: id, details: { sent: res.delivered } });
    return res;
  }

  @Post(':id/paid')
  async markPaid(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MarkPaidDto, @CurrentUser('sub') actorId: string) {
    const res = await this.svc.markPaid(id, dto);
    this.audit.log({ userId: actorId, action: 'UPDATE', entity: 'BillingInvoice', entityId: id, details: { status: 'PAID' } });
    return res;
  }

  @Post(':id/cancel')
  async cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser('sub') actorId: string) {
    const res = await this.svc.cancel(id);
    this.audit.log({ userId: actorId, action: 'UPDATE', entity: 'BillingInvoice', entityId: id, details: { status: 'CANCELLED' } });
    return res;
  }
}
