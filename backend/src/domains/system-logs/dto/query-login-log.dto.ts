import { IsOptional, IsInt, IsString, IsEnum, IsBoolean, MaxLength, Min } from 'class-validator';
import { Transform } from 'class-transformer';
import { LoginLogType } from '@prisma/client';
import { PagedTimeRangeDto } from '@/common/dto/paged-time-range.dto';

export class QueryLoginLogDto extends PagedTimeRangeDto {
  @IsOptional()
  @Transform(({ value }) => parseInt(value, 10))
  @IsInt()
  @Min(1)
  userId?: number;

  @IsOptional()
  @IsEnum(LoginLogType)
  type?: LoginLogType;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === true || value === 'true') return true;
    if (value === false || value === 'false') return false;
    return value;
  })
  @IsBoolean()
  success?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  reasonCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  requestId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  traceId?: string;
}
