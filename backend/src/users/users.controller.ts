import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Permissions } from '../auth/roles.decorator';
import { P } from '../auth/permissions';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';

// Account management. Super Admin manages accounts; a Campus Admin can only
// look them up (any change answers 403 "Account management is restricted to
// Super Admin."); a Developer sees a masked list. See permissions.ts.
@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(private users: UsersService) {}

  @Get()
  @Permissions(P.ACCOUNTS_VIEW)
  list(@Req() req: any) {
    return this.users.list(req.user);
  }

  @Post()
  @Permissions(P.ACCOUNTS_CREATE)
  create(@Req() req: any, @Body() dto: CreateUserDto) {
    return this.users.create(req.user, dto, req);
  }

  // edit, deactivate, reactivate or change role: the service checks which
  @Patch(':id')
  @Permissions(P.ACCOUNTS_EDIT, P.ACCOUNTS_DEACTIVATE, P.ACCOUNTS_REACTIVATE, P.ACCOUNTS_ASSIGN_ROLE)
  update(@Param('id', ParseUUIDPipe) id: string, @Req() req: any, @Body() dto: UpdateUserDto) {
    return this.users.update(req.user, id, dto, req);
  }

  @Patch(':id/password')
  @Permissions(P.ACCOUNTS_RESET_PASSWORD)
  resetPassword(@Param('id', ParseUUIDPipe) id: string, @Req() req: any, @Body() dto: ResetPasswordDto) {
    return this.users.resetPassword(req.user, id, dto, req);
  }

  @Post(':id/revoke-sessions')
  @HttpCode(200)
  @Permissions(P.SESSIONS_REVOKE)
  revokeSessions(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.users.revokeSessions(req.user, id, req);
  }
}
