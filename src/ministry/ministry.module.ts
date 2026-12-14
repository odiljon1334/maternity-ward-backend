import { Module } from '@nestjs/common';
import { MinistryController } from './ministry.controller';
import { MinistryService } from './ministry.service';
import { MinistryDigestService } from './ministry-digest.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { ReportsModule } from '../reports/reports.module';

@Module({
  imports: [NotificationsModule, ReportsModule],
  controllers: [MinistryController],
  providers: [MinistryService, MinistryDigestService],
})
export class MinistryModule {}
