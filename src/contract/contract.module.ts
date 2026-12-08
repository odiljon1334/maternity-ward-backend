import { Module } from '@nestjs/common';
import { ContractService } from './contract.service';
import { CompanyProfileModule } from '../company-profile/company-profile.module';

@Module({
  imports: [CompanyProfileModule],
  providers: [ContractService],
  exports: [ContractService],
})
export class ContractModule {}
