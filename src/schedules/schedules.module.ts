import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { SchedulesController } from './schedules.controller';
import { SchedulesService } from './schedules.service';
import { TelegramModule } from '../telegram/telegram.module';

@Module({
  imports: [
    MulterModule.register({ storage: memoryStorage() }),
    TelegramModule,
  ],
  controllers: [SchedulesController],
  providers: [SchedulesService],
  exports: [SchedulesService],
})
export class SchedulesModule {}
