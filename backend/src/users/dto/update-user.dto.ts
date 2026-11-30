import { Matches, IsBoolean, IsEmail, IsEnum, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { Role } from '@prisma/client';
import { STUDENT_NUMBER, STUDENT_NUMBER_MESSAGE } from '../student-number';

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  fullName?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  userType?: string;

  // students: their 9-digit student number, e.g. 202410231 ("" clears it)
  @IsOptional()
  @Matches(STUDENT_NUMBER, { message: STUDENT_NUMBER_MESSAGE })
  studentNumber?: string;

  @IsOptional()
  @IsUUID()
  tradeUnitId?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  // the acting user's own password, for sensitive changes (deactivating an
  // account; creating, making or demoting a Super Admin)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  currentPassword?: string;
}
