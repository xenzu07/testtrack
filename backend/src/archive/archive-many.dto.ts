import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';

/** "Archive all" on the phone: the items listed in that section. */
export class ArchiveManyDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  ids!: string[];
}
