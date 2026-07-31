import { LogProcessStatus } from '@prisma/client';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PagedTimeRangeDto } from '@/common/dto/paged-time-range.dto';

export class QueryErrorLogDto extends PagedTimeRangeDto {
  @IsOptional()
  @IsEnum(LogProcessStatus)
  processStatus?: LogProcessStatus;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  fingerprint?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  requestId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  traceId?: string;
}
