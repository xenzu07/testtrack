import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles, Permissions } from '../auth/roles.decorator';
import { ReportsService, SIMILAR_ONGOING } from './reports.service';
import { CreateReportDto } from './dto/create-report.dto';
import { ListReportsDto } from './dto/list-reports.dto';
import { RouteReportDto } from './dto/route-report.dto';
import { CreateFeedbackDto } from './dto/create-feedback.dto';
import { photoUpload } from '../common/photo-upload';
import { SignPhotoUrlsInterceptor } from '../storage/sign-photo-urls.interceptor';
import { P } from '../auth/permissions';

@Controller('reports')
@UseGuards(JwtAuthGuard, RolesGuard)
@UseInterceptors(SignPhotoUrlsInterceptor)
export class ReportsController {
  constructor(private reports: ReportsService) {}

  // any logged-in user: dropdown data
  @Get('options')
  options() {
    return this.reports.options();
  }

  @Roles(Role.REPORTER)
  @Post()
  @UseInterceptors(photoUpload)
  create(
    @Req() req: any,
    @Body() dto: CreateReportDto,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('A photo is required to submit a report');
    }
    return this.reports.create(req.user.userId, dto, file);
  }

  // before sending: is the same kind of problem in this room already being
  // handled? (the phone asks right after the problem is chosen)
  @Roles(Role.REPORTER)
  @Get('similar')
  async similar(
    @Query('locationId', ParseUUIDPipe) locationId: string,
    @Query('categoryId', ParseUUIDPipe) categoryId: string,
  ) {
    const exists = await this.reports.similarOngoing(locationId, categoryId);
    return { exists, message: exists ? SIMILAR_ONGOING : null };
  }

  // monthly limit: how many reports this reporter may still send (the phone
  // asks when New report opens)
  @Roles(Role.REPORTER)
  @Get('allowance')
  allowance(@Req() req: any) {
    return this.reports.allowance(req.user.userId);
  }

  @Roles(Role.REPORTER)
  @Get('mine')
  mine(@Req() req: any, @Query('archived') archived?: string) {
    return this.reports.findMine(req.user.userId, archived === 'true');
  }

  @Permissions(P.GSO_MANAGE)
  @Get()
  list(@Query() filters: ListReportsDto) {
    return this.reports.findAll(filters);
  }

  @Permissions(P.GSO_MANAGE)
  @Patch(':id/route')
  route(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: any,
    @Body() dto: RouteReportDto,
  ) {
    return this.reports.routeReport(id, req.user.userId, dto);
  }

  // opening a new report marks it Under review
  @Permissions(P.GSO_MANAGE)
  @Patch(':id/review')
  review(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.reports.startReview(id, req.user.userId);
  }

  @Get(':id')
  one(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.reports.findOne(id, req.user);
  }

  @Roles(Role.REPORTER)
  @Post(':id/feedback')
  feedback(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: any,
    @Body() dto: CreateFeedbackDto,
  ) {
    return this.reports.addFeedback(id, req.user.userId, dto);
  }
}
