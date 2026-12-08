import { Module } from '@nestjs/common';
import { SentryModule } from '@sentry/nestjs/setup';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { THROTTLERS } from './common/throttle/auth-throttle';
import { ScheduleModule } from '@nestjs/schedule';

import { PrismaModule } from './prisma/prisma.module';
import { CommonModule } from './common/common.module';
import { AuthModule } from './auth/auth.module';
import { DepartmentsModule } from './departments/departments.module';
import { PositionsModule } from './positions/positions.module';
import { EmployeesModule } from './employees/employees.module';
import { ShiftsModule } from './shifts/shifts.module';
import { SchedulesModule } from './schedules/schedules.module';
import { AttendanceModule } from './attendance/attendance.module';
import { WorkSitesModule } from './work-sites/work-sites.module';
import { PayrollModule } from './payroll/payroll.module';
import { TelegramModule } from './telegram/telegram.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { CronModule } from './cron/cron.module';
import { ReportsModule } from './reports/reports.module';
import { HospitalsModule } from './hospitals/hospitals.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PaymentsModule } from './payments/payments.module';
import { AuditLogModule } from './audit-log/audit-log.module';
import { MinistryModule } from './ministry/ministry.module';
import { HikConnectModule } from './hikconnect/hikconnect.module';
import { HealthModule } from './health/health.module';
import { LeaveModule } from './leave/leave.module';
import { AttendanceNoticesModule } from './attendance-notices/attendance-notices.module';
import { ShiftSwapsModule } from './shift-swaps/shift-swaps.module';
import { OpenShiftsModule } from './open-shifts/open-shifts.module';
import { PushModule } from './push/push.module';
import { BirthdayModule } from './birthday/birthday.module';
import { HikvisionModule } from './hikvision/hikvision.module';
import { TerminalOpsModule } from './hikvision/terminal-ops.module';
import { LocationModule } from './location/location.module';
import { UsersModule } from './users/users.module';
import { DidoxModule } from './didox/didox.module';
import { PublicModule } from './public/public.module';
import { SupportBotModule } from './support-bot/support-bot.module';
import { TrialLeadsModule } from './trial-leads/trial-leads.module';
import { CompanyProfileModule } from './company-profile/company-profile.module';
import { BillingInvoicesModule } from './billing-invoices/billing-invoices.module';
import { CompensationModule } from './compensation/compensation.module';
import { SchedulePlanningModule } from './schedule-planning/schedule-planning.module';
import { OperationalCenterModule } from './operational-center/operational-center.module';

@Module({
  imports: [
    // Sentry — instrument.ts'da SENTRY_DSN bo'lsa ishga tushadi (Faza 3).
    // Bu HAR DOIM birinchi bo'lib ro'yxatga olinishi tavsiya etiladi.
    SentryModule.forRoot(),

    // Config — .env loading
    ConfigModule.forRoot({ isGlobal: true }),

    // Rate limiting — faqat login endpoint uchun (auth.controller.ts da @UseGuards)
    // Barcha boshqa endpointlar JWT bilan himoyalangan + Nginx rate limit bor
    // Har bir route faqat o'ziga tegishli cheklovni ishlatadi, qolganlarini
    // SkipThrottle bilan o'tkazadi (common/throttle/auth-throttle.ts).
    ThrottlerModule.forRoot(THROTTLERS),

    // Cron scheduler
    ScheduleModule.forRoot(),

    // Database
    PrismaModule,
    CommonModule,

    // Feature modules
    AuthModule,
    DepartmentsModule,
    PositionsModule,
    EmployeesModule,
    ShiftsModule,
    SchedulesModule,
    AttendanceModule,
    WorkSitesModule,
    PayrollModule,
    TelegramModule,
    PublicModule,
    SupportBotModule,
    TrialLeadsModule,
    CompanyProfileModule,
    BillingInvoicesModule,
    DashboardModule,
    CronModule,
    ReportsModule,
    HospitalsModule,
    NotificationsModule,
    PaymentsModule,
    AuditLogModule,
    MinistryModule,
    HikConnectModule,
    HikvisionModule,
    TerminalOpsModule,
    HealthModule,
    LeaveModule,
    AttendanceNoticesModule,
    ShiftSwapsModule,
    OpenShiftsModule,
    PushModule,
    BirthdayModule,
    LocationModule,
    UsersModule,
    DidoxModule,
    CompensationModule,
    SchedulePlanningModule,
    OperationalCenterModule,
  ],
  providers: [],
})
export class AppModule {}
