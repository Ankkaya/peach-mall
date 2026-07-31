import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { PagedTimeRangeDto } from '@/common/dto/paged-time-range.dto';

export class QueryAccessLogDto extends PagedTimeRangeDto {
  @IsOptional()
  @IsString()
  @MaxLength(512)
  route?: string;

  @IsOptional()
  @IsIn(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'])
  method?: string;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(100)
  @Max(599)
  statusCode?: number;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true'
    ? true
    : value === false || value === 'false'
      ? false
      : value)
  @IsBoolean()
  slow?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  requestId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  traceId?: string;
}
