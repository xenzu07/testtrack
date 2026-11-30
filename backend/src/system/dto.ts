import { Role } from '@prisma/client';
import { IsBoolean, IsEmail, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { IsAcceptablePassword } from '../auth/password';

const TEST_ROLES = [Role.REPORTER, Role.TECHNICIAN, Role.COORDINATOR];

export class CreateTestAccountDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  fullName: string;

  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsAcceptablePassword()
  password: string;

  // never Super Admin, Developer or Campus Admin
  @IsIn(TEST_ROLES, { message: 'A test account can be a reporter, technician or coordinator' })
  role: Role;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  userType?: string;

  @ValidateIf((o: CreateTestAccountDto) => o.role === Role.TECHNICIAN)
  @IsUUID()
  tradeUnitId?: string;
}

export class UpdateTestAccountDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  fullName?: string;

  @IsOptional()
  @IsIn(TEST_ROLES, { message: 'A test account can be a reporter, technician or coordinator' })
  role?: Role;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  userType?: string;

  @IsOptional()
  @IsUUID()
  tradeUnitId?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsAcceptablePassword()
  password?: string;
}

export class CreateFlagDto {
  @IsString()
  @MaxLength(61)
  key: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class UpdateFlagDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;
}

export class MaintenanceDto {
  @IsBoolean()
  enabled: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  message?: string;
}

export class SettingsDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  campusName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  officeName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  schoolYear?: string;
}
