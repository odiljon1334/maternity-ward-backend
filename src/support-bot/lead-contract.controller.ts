import { BadRequestException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { TrialLead, UserRole } from '@prisma/client';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { ContractService, TrialContractData } from '../contract/contract.service';
import { SupportBotService } from './support-bot.service';

const PLANS = ['start', 'biznes', 'korporativ'] as const;

export function leadToContract(lead: TrialLead): TrialContractData {
  return {
    fullName: lead.contactName,
    phone: lead.phone,
    institutionName: lead.institutionName,
    staffCount: lead.staffCount,
    plan: (PLANS as readonly string[]).includes(lead.plan ?? '') ? (lead.plan as TrialContractData['plan']) : null,
    faceId: lead.faceId,
    contactTime: lead.contactTime,
    startDate: new Date(),
  };
}

/** Panel > Yangi so'rovlar: 14 kunlik sinov shartnomasi (PDF / Telegram) */
@Controller('trial-leads')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPER_ADMIN)
export class LeadContractController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contracts: ContractService,
    private readonly supportBot: SupportBotService,
    private readonly audit: AuditLogService,
  ) {}

  @Get(':id/contract')
  async pdf(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const lead = await this.lead(id);
    const buffer = await this.contracts.generateTrialContractPdf(leadToContract(lead));
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="sinov-shartnomasi.pdf"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  @Post(':id/contract/send')
  async send(@Param('id', ParseUUIDPipe) id: string, @CurrentUser('sub') actorId: string) {
    const lead = await this.lead(id);
    if (!lead.telegramChatId) {
      throw new BadRequestException("Mijoz Telegram bot orqali yozmagan — PDF'ni yuklab olib yuboring");
    }
    const buffer = await this.contracts.generateTrialContractPdf(leadToContract(lead));
    const ok = await this.supportBot.sendDocumentToChat(
      lead.telegramChatId,
      buffer,
      'sinov-shartnomasi.pdf',
      "📄 <b>14 kunlik bepul sinov shartnomasi</b>\n\nTanishib chiqing. Savollar bo'lsa shu yerga yozing.",
    );
    if (!ok) throw new BadRequestException("Telegram'ga yuborib bo'lmadi (mijoz botni bloklagan bo'lishi mumkin)");
    if (lead.status === 'NEW') {
      await this.prisma.trialLead.update({ where: { id }, data: { status: 'CONTACTED' } });
    }
    this.audit.log({ userId: actorId, action: 'UPDATE', entity: 'TrialLead', entityId: id, details: { contractSent: true } });
    return { ok: true };
  }

  private async lead(id: string) {
    const lead = await this.prisma.trialLead.findUnique({ where: { id } });
    if (!lead) throw new NotFoundException("So'rov topilmadi");
    return lead;
  }
}
