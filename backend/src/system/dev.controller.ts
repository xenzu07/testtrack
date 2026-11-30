import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Permissions } from '../auth/roles.decorator';
import { P, appEnv } from '../auth/permissions';
import { DevService } from './dev.service';
import { SettingsService } from './settings.service';
import { CreateFlagDto, CreateTestAccountDto, MaintenanceDto, UpdateFlagDto, UpdateTestAccountDto } from './dto';

// Developer tools (and the system switches a Super Admin also holds).
// Test-account changes are refused in production (see DevService).
@Controller('dev')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DevController {
  constructor(
    private dev: DevService,
    private settings: SettingsService,
  ) {}

  @Get('health')
  @Permissions(P.DEV_HEALTH_VIEW)
  health() {
    return this.dev.health();
  }

  // for the environment and maintenance banners
  @Get('environment')
  @Permissions(P.DEV_HEALTH_VIEW, P.DEV_API_DOCS_VIEW, P.DEV_MAINTENANCE_TOGGLE)
  async environment() {
    return { environment: appEnv(), maintenance: await this.settings.maintenance() };
  }

  @Get('routes')
  @Permissions(P.DEV_API_DOCS_VIEW)
  routes() {
    return this.dev.routes();
  }

  @Get('feature-flags')
  @Permissions(P.DEV_FEATURE_FLAGS_MANAGE)
  flags() {
    return this.dev.flags();
  }

  @Post('feature-flags')
  @Permissions(P.DEV_FEATURE_FLAGS_MANAGE)
  createFlag(@Req() req: any, @Body() dto: CreateFlagDto) {
    return this.dev.createFlag(req.user, dto.key, dto.description, dto.enabled ?? false, req);
  }

  @Patch('feature-flags/:key')
  @Permissions(P.DEV_FEATURE_FLAGS_MANAGE)
  updateFlag(@Req() req: any, @Param('key') key: string, @Body() dto: UpdateFlagDto) {
    return this.dev.updateFlag(req.user, key, dto.enabled, dto.description, req);
  }

  @Get('maintenance')
  @Permissions(P.DEV_MAINTENANCE_TOGGLE)
  maintenance() {
    return this.settings.maintenance();
  }

  @Patch('maintenance')
  @Permissions(P.DEV_MAINTENANCE_TOGGLE)
  setMaintenance(@Req() req: any, @Body() dto: MaintenanceDto) {
    return this.dev.setMaintenance(req.user, dto.enabled, dto.message, req);
  }

  @Get('test-accounts')
  @Permissions(P.DEV_TEST_ACCOUNTS_MANAGE)
  async testAccounts() {
    return { environment: appEnv(), allowed: appEnv() !== 'production', items: await this.dev.testAccounts() };
  }

  @Post('test-accounts')
  @Permissions(P.DEV_TEST_ACCOUNTS_MANAGE)
  createTestAccount(@Req() req: any, @Body() dto: CreateTestAccountDto) {
    return this.dev.createTestAccount(req.user, dto, req);
  }

  @Patch('test-accounts/:id')
  @Permissions(P.DEV_TEST_ACCOUNTS_MANAGE)
  updateTestAccount(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTestAccountDto) {
    return this.dev.updateTestAccount(req.user, id, dto, req);
  }

  @Delete('test-accounts/:id')
  @Permissions(P.DEV_TEST_ACCOUNTS_MANAGE)
  deleteTestAccount(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.dev.deleteTestAccount(req.user, id, req);
  }
}
