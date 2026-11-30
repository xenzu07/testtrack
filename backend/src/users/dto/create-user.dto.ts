import { Matches, IsEmail, IsEnum, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { Role } from '@prisma/client';
import { STUDENT_NUMBER, STUDENT_NUMBER_MESSAGE } from '../student-number';
import { IsAcceptablePassword } from '../../auth/password';

export class CreateUserDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  fullName: string;

  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsAcceptablePassword()
  password: string;

  @IsEnum(Role)
  role: Role;

  // student / faculty / staff (reporters only)
  @IsOptional()
  @IsString()
  @MaxLength(30)
  userType?: string;

  // students: their 9-digit student number, e.g. 202410231 ("" clears it)
  @IsOptional()
  @Matches(STUDENT_NUMBER, { message: STUDENT_NUMBER_MESSAGE })
  studentNumber?: string;

  // required for technicians
  @ValidateIf((o: CreateUserDto) => o.role === Role.TECHNICIAN)
  @IsUUID()
  tradeUnitId?: string;

  // the acting user's own password, for sensitive changes (deactivating an
  // account; creating, making or demoting a Super Admin)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  currentPassword?: string;
}
