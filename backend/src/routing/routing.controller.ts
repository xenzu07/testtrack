import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { PriorityService } from '../priority/priority.service';
import { ReviewPriorityDto } from './dto/review.dto';
import { RoutingService } from './routing.service';

// Coordinator tools for Phase 5: the routing queue, technician
// recommendations and priority review/override.
// Paths under /reports/:id/... have more segments than /reports/:id, so they
// never clash with the existing report routes.
@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.COORDINATOR, Role.ADMIN)
export class RoutingController {
  constructor(
    private routing: RoutingService,
    private priority: PriorityService,
  ) {}

  @Get('routing/queue')
  queue() {
    return this.routing.queue();
  }

  @Get('reports/:id/recommendation')
  recommendation(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('tradeUnitId', new ParseUUIDPipe({ optional: true }))
    tradeUnitId?: string,
  ) {
    return this.routing.recommendation(id, tradeUnitId);
  }

  @Get('reports/:id/priority')
  priorityDetails(@Param('id', ParseUUIDPipe) id: string) {
    return this.priority.details(id);
  }

  // action "confirm": agree with the automatic result
  // action "adjust": set a priority (or null = back to automatic) with a reason
  @Post('reports/:id/priority')
  @HttpCode(200)
  async review(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: any,
    @Body() dto: ReviewPriorityDto,
  ) {
    if (dto.action === 'confirm') {
      await this.priority.confirm(id, req.user.userId);
      return this.priority.details(id);
    }
    return this.priority.adjust(
      id,
      req.user.userId,
      dto.priority ?? null,
      dto.reason ?? '',
    );
  }
}
