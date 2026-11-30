import { Global, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { DevController } from './dev.controller';
import { DevService } from './dev.service';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

// Global: the access guard and sign-in read maintenance mode from here
@Global()
@Module({
  imports: [DiscoveryModule],
  controllers: [DevController, SettingsController],
  providers: [DevService, SettingsService],
  exports: [SettingsService],
})
export class SystemModule {}
