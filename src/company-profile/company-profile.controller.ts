import { Body, Controller, Delete, Get, Patch, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { UserRole } from '@prisma/client';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { imageUpload } from '../common/utils/upload.util';
import { CompanyProfileService } from './company-profile.service';
import { UpdateCompanyProfileDto } from './dto/update-company-profile.dto';

@Controller('company-profile')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPER_ADMIN)
export class CompanyProfileController {
  constructor(private readonly svc: CompanyProfileService) {}

  @Get()
  get() {
    return this.svc.get();
  }

  @Patch()
  update(@Body() dto: UpdateCompanyProfileDto) {
    return this.svc.update(dto);
  }

  @Post('logo')
  @UseInterceptors(FileInterceptor('logo', imageUpload(3)))
  uploadLogo(@UploadedFile() file: Express.Multer.File) {
    return this.svc.updateLogo(file?.buffer);
  }

  @Delete('logo')
  removeLogo() {
    return this.svc.removeLogo();
  }
}
