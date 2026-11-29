import { Global, Module } from '@nestjs/common';
import { TechniciansModule } from '../technicians/technicians.module';
import { PriorityService } from '../priority/priority.service';
import { RoutingController } from './routing.controller';
import { RoutingService } from './routing.service';

// Priority scoring and assignment recommendation live in their own folders
// (src/priority, src/routing) and are provided here together; the priority
// service is exported so report creation can score new reports.
@Global()
@Module({
  imports: [TechniciansModule],
  controllers: [RoutingController],
  providers: [PriorityService, RoutingService],
  exports: [PriorityService],
})
export class RoutingModule {}
