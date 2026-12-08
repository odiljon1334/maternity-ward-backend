import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { TenantScopeGuard } from '../common/guards/tenant-scope.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RepairKind, TerminalOpsService } from './terminal-ops.service';

/**
 * Terminal boshqaruvi — faqat SUPER_ADMIN va biriktirilgan ASSISTANT_ADMIN.
 * Super admin istalgan terminalni, yordamchi admin faqat o'z muassasasinikini
 * ko'radi (TenantScopeGuard tasdiqlagan hospitalId).
 */
@UseGuards(JwtAuthGuard, RolesGuard, TenantScopeGuard)
@Roles(UserRole.SUPER_ADMIN, UserRole.ASSISTANT_ADMIN)
@Controller('hikvision/terminals/:id')
export class TerminalOpsController {
  constructor(private readonly ops: TerminalOpsService) {}

  private actor(userId: string, role: UserRole, hospitalId: string | null) {
    return {
      userId,
      hospitalScope: role === UserRole.SUPER_ADMIN ? null : hospitalId,
    };
  }

  @Get('info')
  info(
    @Param('id') id: string,
    @CurrentUser('sub') uid: string,
    @CurrentUser('role') role: UserRole,
    @CurrentUser('hospitalId') h: string | null,
  ) {
    return this.ops.info(id, this.actor(uid, role, h));
  }

  @Post('time')
  syncTime(
    @Param('id') id: string,
    @CurrentUser('sub') uid: string,
    @CurrentUser('role') role: UserRole,
    @CurrentUser('hospitalId') h: string | null,
  ) {
    return this.ops.syncTime(id, this.actor(uid, role, h));
  }

  @Get('compare')
  compare(
    @Param('id') id: string,
    @CurrentUser('sub') uid: string,
    @CurrentUser('role') role: UserRole,
    @CurrentUser('hospitalId') h: string | null,
  ) {
    return this.ops.compare(id, this.actor(uid, role, h));
  }

  @Post('repair')
  repair(
    @Param('id') id: string,
    @Body() body: { kind: RepairKind },
    @CurrentUser('sub') uid: string,
    @CurrentUser('role') role: UserRole,
    @CurrentUser('hospitalId') h: string | null,
  ) {
    return this.ops.repair(id, body?.kind, this.actor(uid, role, h));
  }

  /** Oraliq berilmasa — oxirgi 24 soat */
  @Post('backfill')
  backfill(
    @Param('id') id: string,
    @Body() body: { from?: string; to?: string },
    @CurrentUser('sub') uid: string,
    @CurrentUser('role') role: UserRole,
    @CurrentUser('hospitalId') h: string | null,
  ) {
    const to = body?.to ? new Date(body.to) : new Date();
    const from = body?.from
      ? new Date(body.from)
      : new Date(to.getTime() - 86_400_000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()))
      throw new BadRequestException('Sana noto‘g‘ri');
    return this.ops.backfill(id, from, to, this.actor(uid, role, h));
  }

  @Get('logs')
  logs(
    @Param('id') id: string,
    @Query('limit') limit: string | undefined,
    @CurrentUser('sub') uid: string,
    @CurrentUser('role') role: UserRole,
    @CurrentUser('hospitalId') h: string | null,
  ) {
    return this.ops.logs(id, this.actor(uid, role, h), Number(limit) || 50);
  }
}
