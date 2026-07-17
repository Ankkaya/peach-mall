import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateTenantAdminDto {
  @ApiPropertyOptional({ nullable: true })
  @IsString()
  @MaxLength(100)
  @IsOptional()
  name?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsEmail()
  @MaxLength(100)
  @IsOptional()
  email?: string | null;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  isEnabled?: boolean;
}
