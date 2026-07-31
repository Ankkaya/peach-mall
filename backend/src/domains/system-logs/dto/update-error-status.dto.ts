import { LogProcessStatus } from '@prisma/client';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateErrorStatusDto {
  @IsEnum(LogProcessStatus)
  processStatus!: LogProcessStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  processNote?: string;
}
