import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AttendanceModule } from '../attendance/attendance.module';
import { HikvisionModule } from './hikvision.module';
import { TerminalOpsController } from './terminal-ops.controller';
import { TerminalOpsService } from './terminal-ops.service';

/** Terminal boshqaruvi — HikvisionModule va AttendanceModule ustida (aylanma bog'liqliksiz) */
@Module({
  imports: [PrismaModule, HikvisionModule, AttendanceModule],
  controllers: [TerminalOpsController],
  providers: [TerminalOpsService],
})
export class TerminalOpsModule {}
