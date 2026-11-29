import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { PersonalArchiveService } from './personal-archive.service';
import { ArchiveManyDto } from './archive-many.dto';

// Each person's own archive on the phone (the three-dot menu):
//   reporters  their reports        POST/DELETE /me/archive/reports/:id
//   technicians their jobs           POST/DELETE /me/archive/jobs/:jobOrderId
@Controller('me/archive')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PersonalArchiveController {
  constructor(private archive: PersonalArchiveService) {}

  // "Archive all" in the Done section
  @Roles(Role.REPORTER)
  @Post('reports')
  @HttpCode(200)
  archiveReports(@Body() dto: ArchiveManyDto, @Req() req: any) {
    return this.archive.archiveReports(dto.ids, req.user.userId);
  }

  @Roles(Role.REPORTER)
  @Post('reports/:id')
  @HttpCode(200)
  archiveReport(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.archive.setReport(id, req.user.userId, true);
  }

  @Roles(Role.REPORTER)
  @Delete('reports/:id')
  restoreReport(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.archive.setReport(id, req.user.userId, false);
  }

  // "Archive all" in the Closed section
  @Roles(Role.TECHNICIAN)
  @Post('jobs')
  @HttpCode(200)
  archiveJobs(@Body() dto: ArchiveManyDto, @Req() req: any) {
    return this.archive.archiveJobs(dto.ids, req.user.userId);
  }

  @Roles(Role.TECHNICIAN)
  @Post('jobs/:id')
  @HttpCode(200)
  archiveJob(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.archive.setJob(id, req.user.userId, true);
  }

  @Roles(Role.TECHNICIAN)
  @Delete('jobs/:id')
  restoreJob(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.archive.setJob(id, req.user.userId, false);
  }
}
