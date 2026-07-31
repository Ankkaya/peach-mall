import { AlertLifecycle } from '@prisma/client';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PagedTimeRangeDto } from '@/common/dto/paged-time-range.dto';

export class QueryAlertDto extends PagedTimeRangeDto {
  @IsOptional()
  @IsEnum(AlertLifecycle)
  lifecycle?: AlertLifecycle;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  fingerprint?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  severity?: string;
}
