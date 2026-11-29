import { Module } from '@nestjs/common';
import { ArchiveController } from './archive.controller';
import { ArchiveService } from './archive.service';
import { PersonalArchiveController } from './personal-archive.controller';
import { PersonalArchiveService } from './personal-archive.service';

@Module({
  controllers: [ArchiveController, PersonalArchiveController],
  providers: [ArchiveService, PersonalArchiveService],
  exports: [ArchiveService, PersonalArchiveService],
})
export class ArchiveModule {}
