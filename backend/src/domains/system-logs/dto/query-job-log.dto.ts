import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PagedTimeRangeDto } from '@/common/dto/paged-time-range.dto';

export class QueryJobLogDto extends PagedTimeRangeDto {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  jobName?: string;

  @IsOptional()
  @IsIn(['RUNNING', 'SUCCEEDED', 'FAILED'])
  status?: string;

  @IsOptional()
  @IsIn(['SCHEDULED', 'MANUAL', 'RETRY'])
  trigger?: string;
}
