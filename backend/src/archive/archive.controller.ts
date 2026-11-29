import {
  Controller,
  Delete,
  Get,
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
import { ArchiveService } from './archive.service';

// coordinators/admins decide what is archived; everyone else only sees the
// effect (archived items leave their lists)
@Controller('archive')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.COORDINATOR, Role.ADMIN)
export class ArchiveController {
  constructor(private archive: ArchiveService) {}

  @Get()
  info() {
    return this.archive.info();
  }

  @Post('closed')
  @HttpCode(200)
  archiveAllClosed(@Req() req: any) {
    return this.archive.archiveAllClosed(req.user.userId);
  }

  @Post('reports/:id')
  @HttpCode(200)
  archiveOne(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.archive.archive(id, req.user.userId);
  }

  @Delete('reports/:id')
  restore(@Param('id', ParseUUIDPipe) id: string) {
    return this.archive.restore(id);
  }

  // ---- Job Order Forms
  @Post('forms/accepted')
  @HttpCode(200)
  archiveAllAccepted(@Req() req: any) {
    return this.archive.archiveAllAccepted(req.user.userId);
  }

  @Post('forms/:id')
  @HttpCode(200)
  archiveForm(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.archive.archiveForm(id, req.user.userId);
  }

  @Delete('forms/:id')
  restoreForm(@Param('id', ParseUUIDPipe) id: string) {
    return this.archive.restoreForm(id);
  }
}
