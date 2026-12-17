import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { imageUpload } from '../common/utils/upload.util';
import { AttendanceService } from './attendance.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { UserRole } from '@prisma/client';
import { SelfCheckInDto } from './dto/self-check-in.dto';
import { TenantScopeGuard } from '../common/guards/tenant-scope.guard';

@Controller('attendance')
@UseGuards(JwtAuthGuard, RolesGuard, TenantScopeGuard)
export class AttendanceController {
  constructor(private readonly service: AttendanceService) {}

  @Get('daily')
  getDailyAttendance(
    @CurrentUser('hospitalId') jwtHospitalId: string | null,
    @Query('date') date?: string,
    @Query('departmentId') departmentId?: string,
    @Query('targetHospitalId') targetHospitalId?: string,
  ) {
    const hospitalId = jwtHospitalId || targetHospitalId || undefined;
    return this.service.getDailyAttendance(
      date || new Date().toISOString().slice(0, 10),
      departmentId,
      hospitalId,
    );
  }

  @Get('my')
  getMyAttendance(
    @CurrentUser('sub') userId: string,
    @Query('month') month: string,
    @Query('year') year: string,
  ) {
    return this.service.getMyAttendance(
      userId,
      +month || new Date().getMonth() + 1,
      +year || new Date().getFullYear(),
    );
  }

  @Get('employee/:id')
  getEmployeeAttendance(
    @Param('id') id: string,
    @Query('month') month: string,
    @Query('year') year: string,
    @CurrentUser('hospitalId') hospitalId: string | null,
  ) {
    return this.service.getEmployeeAttendance(
      id,
      +month || new Date().getMonth() + 1,
      +year || new Date().getFullYear(),
      // Grafigi bor, lekin hali davomat yozuvi yo'q kunlar ham ko'rsatiladi —
      // "Kelishi kerak / Ketishi kerak" ustunlari shundan to'ladi
      { includePlanned: true, hospitalId },
    );
  }

  @Get('weekly-stats/:employeeId')
  getWeeklyStats(
    @Param('employeeId') employeeId: string,
    @Query('weekStart') weekStart: string,
    @CurrentUser('hospitalId') hospitalId: string | null,
  ) {
    return this.service.getWeeklyStats(employeeId, weekStart, hospitalId);
  }

  /**
   * EMPLOYEE o'zi GPS + selfie bilan davomat belgilaydi.
   * multipart/form-data: selfie (check-in uchun majburiy) + GPS maydonlar (majburiy).
   */
  @Post('self-checkin')
  @Roles(UserRole.EMPLOYEE)
  @UseInterceptors(FileInterceptor('selfie', imageUpload(8)))
  selfCheckIn(
    @CurrentUser('sub') userId: string,
    @Body('gpsLat') gpsLat?: string,
    @Body('gpsLng') gpsLng?: string,
    @Body('gpsAccuracy') gpsAccuracy?: string,
    @Body('expectedAction') expectedAction?: string,
    @Body('mocked') mocked?: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    const dto = new SelfCheckInDto();
    // Noto'g'ri qiymat (masalan "abc") NaN bo'lib qolmasin — NaN masofa
    // geofence tekshiruvidan har doim o'tib ketardi. Servis bo'sh
    // koordinatani rad etadi.
    const num = (v?: string) => {
      if (v === undefined || v === null || String(v).trim() === '')
        return undefined;
      const n = Number(v);
      return Number.isFinite(n) ? n : undefined;
    };
    dto.gpsLat = num(gpsLat);
    dto.gpsLng = num(gpsLng);
    dto.gpsAccuracy = num(gpsAccuracy);
    if (expectedAction === 'CHECK_IN' || expectedAction === 'CHECK_OUT') {
      dto.expectedAction = expectedAction;
    }
    dto.mocked = mocked === 'true' || mocked === '1';
    return this.service.selfCheckIn(userId, dto, file?.buffer);
  }

  /**
   * Xodimning hozirgi holati — server qaror qiladi: kelish, ketish yoki
   * yakunlangan (tungi smena yarim tundan o'tgan bo'lsa ham to'g'ri).
   * Mobil check-in ekrani va pastki menyu shundan foydalanadi.
   */
  @Get('self/today')
  @Roles(UserRole.EMPLOYEE)
  getSelfToday(@CurrentUser('sub') userId: string) {
    return this.service.getSelfToday(userId);
  }

  // XAVFSIZLIK (2026-09-23 audit): `set-hospital-gps` va `set-employee-gps`
  // olib tashlandi — ular XODIMGA geofence markazini o'zi belgilash imkonini
  // berardi (masalan uyidan turib, keyin har kuni uydan check-in qilish).
  // Muassasa markazini endi faqat DIRECTOR/ADMIN `PUT /hospitals/me/gps`
  // orqali belgilaydi.

  /**
   * Admin: xodimning (adashib belgilangan) ish joyi GPS'ini tozalaydi,
   * shunda xodim keyingi safar ilovaga kirganda qaytadan to'g'ri joyda
   * turib belgilay oladi.
   */
  @Post('reset-employee-gps/:employeeId')
  @Roles(
    UserRole.SUPER_ADMIN,
    UserRole.ASSISTANT_ADMIN,
    UserRole.ADMIN,
    UserRole.DIRECTOR,
  )
  resetEmployeeGps(
    @Param('employeeId') employeeId: string,
    @CurrentUser('hospitalId') hospitalId: string | null,
    @Query('targetHospitalId') targetHospitalId?: string,
  ) {
    return this.service.resetEmployeeGps(
      employeeId,
      hospitalId || targetHospitalId || null,
    );
  }

  @Post('manual-checkin')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DIRECTOR)
  manualCheckIn(
    @Body()
    body: {
      employeeId: string;
      checkInTime: string;
      note?: string;
      workDate?: string;
    },
    @CurrentUser('hospitalId') hospitalId: string | null,
    @CurrentUser('sub') userId: string,
  ) {
    return this.service.manualCheckIn(
      body.employeeId,
      body.checkInTime,
      body.note,
      hospitalId,
      body.workDate,
      userId,
    );
  }

  @Post('mark-absent')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.DIRECTOR)
  markAbsent(
    @CurrentUser('hospitalId') jwtHospitalId: string | null,
    @Query('targetHospitalId') targetHospitalId?: string,
  ) {
    // ADMIN/DIRECTOR — faqat o'z muassasasi; SUPER_ADMIN — tanlangan muassasa
    // (tanlanmasa — hammasi, cron bilan bir xil)
    return this.service.markAbsentForToday(
      jwtHospitalId || targetHospitalId || null,
    );
  }
}
