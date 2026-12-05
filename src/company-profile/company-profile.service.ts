import { BadRequestException, Injectable } from '@nestjs/common';
import { CompanyProfile } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { UPLOAD_DIR } from '../common/constants';
import { processAndSaveLogo } from '../common/utils/image.util';
import { UpdateCompanyProfileDto } from './dto/update-company-profile.dto';

const ID = 'default';

/** StaffPlusPRO (ijrochi) rekvizitlari — shartnoma va hisob-varaq uchun yagona manba */
@Injectable()
export class CompanyProfileService {
  constructor(private readonly prisma: PrismaService) {}

  get(): Promise<CompanyProfile> {
    return this.prisma.companyProfile.upsert({
      where: { id: ID },
      update: {},
      create: { id: ID },
    });
  }

  async update(dto: UpdateCompanyProfileDto): Promise<CompanyProfile> {
    const data = Object.fromEntries(
      Object.entries(dto).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]),
    );
    return this.prisma.companyProfile.upsert({
      where: { id: ID },
      update: data,
      create: { id: ID, ...data },
    });
  }

  async updateLogo(buffer: Buffer): Promise<CompanyProfile> {
    if (!buffer?.length) throw new BadRequestException('Logotip fayli yuklanmadi');
    const current = await this.get();
    const { filename } = await processAndSaveLogo(
      buffer,
      UPLOAD_DIR,
      `company-logo-${Date.now()}`,
    );
    if (current.logoUrl) fs.rmSync(logoPath(current.logoUrl)!, { force: true });
    return this.prisma.companyProfile.update({
      where: { id: ID },
      data: { logoUrl: `/uploads/${filename}` },
    });
  }

  async removeLogo(): Promise<CompanyProfile> {
    const current = await this.get();
    if (current.logoUrl) fs.rmSync(logoPath(current.logoUrl)!, { force: true });
    return this.prisma.companyProfile.update({
      where: { id: ID },
      data: { logoUrl: null },
    });
  }
}

/** "/uploads/x.png" → diskdagi yo'l (PDF'ga rasm qo'yish uchun); boshqa ko'rinish — null */
export function logoPath(logoUrl: string | null | undefined): string | null {
  const m = logoUrl?.match(/^\/uploads\/([\w.-]+)$/);
  return m ? path.join(UPLOAD_DIR, m[1]) : null;
}
