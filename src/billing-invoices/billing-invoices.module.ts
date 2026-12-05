import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { TelegramModule } from '../telegram/telegram.module';
import { CompanyProfileModule } from '../company-profile/company-profile.module';
import { BillingInvoicesController } from './billing-invoices.controller';
import { BillingInvoicesService } from './billing-invoices.service';

@Module({
  imports: [PaymentsModule, TelegramModule, CompanyProfileModule],
  controllers: [BillingInvoicesController],
  providers: [BillingInvoicesService],
})
export class BillingInvoicesModule {}
