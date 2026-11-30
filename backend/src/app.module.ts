import { ArchiveModule } from './archive/archive.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { ReportsModule } from './reports/reports.module';
import { JobOrdersModule } from './job-orders/job-orders.module';
import { EventsModule } from './events/events.module';
import { UsersModule } from './users/users.module';
import { StorageModule } from './storage/storage.module';
import { TechniciansModule } from './technicians/technicians.module';
import { RoutingModule } from './routing/routing.module';
import { FormsModule } from './forms/forms.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AuditModule } from './audit/audit.module';
import { SystemModule } from './system/system.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuditModule,
    SystemModule,
    StorageModule,
    AuthModule,
    ReportsModule,
    JobOrdersModule,
    EventsModule,
    UsersModule,
    TechniciansModule,
    RoutingModule,
    FormsModule,
    AnalyticsModule,
    NotificationsModule,
    ArchiveModule,
  ],
})
export class AppModule {}