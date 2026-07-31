import { IsOptional, IsInt, IsString, IsEnum, MaxLength, Max, Min } from 'class-validator';
import { Transform } from 'class-transformer';
import { LogAction } from '@prisma/client';
import { PagedTimeRangeDto } from '@/common/dto/paged-time-range.dto';

export class QueryOperationLogDto extends PagedTimeRangeDto {
  @IsOptional()
  @Transform(({ value }) => parseInt(value, 10))
  @IsInt()
  @Min(1)
  userId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  module?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  method?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  path?: string;

  @IsOptional()
  @Transform(({ value }) => parseInt(value, 10))
  @IsInt()
  @Min(100)
  @Max(599)
  statusCode?: number;

  @IsOptional()
  @IsEnum(LogAction)
  action?: LogAction;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  requestId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  traceId?: string;
}
