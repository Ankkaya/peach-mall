import { Transform } from 'class-transformer';
import {
  IsISO8601,
  IsInt,
  Matches,
  Max,
  Min,
  Validate,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  type ValidationArguments,
} from 'class-validator';

const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_LOG_QUERY_RANGE_MS = 31 * DAY_MS;

function toInteger(value: unknown): unknown {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string' || value.trim() === '') return value;
  return Number(value);
}

@ValidatorConstraint({ name: 'logTimeRange', async: false })
class LogTimeRangeConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const object = args.object as { startTime?: unknown; endTime?: unknown };
    if (typeof object.startTime !== 'string' || typeof object.endTime !== 'string') {
      return false;
    }
    const start = Date.parse(object.startTime);
    const end = Date.parse(object.endTime);
    return Number.isFinite(start)
      && Number.isFinite(end)
      && start <= end
      && end - start <= MAX_LOG_QUERY_RANGE_MS;
  }

  defaultMessage(): string {
    return '时间范围必须正序且不能超过31天';
  }
}

export class PagedTimeRangeDto {
  @Transform(({ value }) => toInteger(value))
  @IsInt()
  @Min(1)
  page = 1;

  @Transform(({ value }) => toInteger(value))
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;

  @IsISO8601({ strict: true })
  @Matches(/T/)
  startTime: string;

  @IsISO8601({ strict: true })
  @Matches(/T/)
  endTime: string;

  @Validate(LogTimeRangeConstraint)
  readonly timeRange = true;

  constructor() {
    const end = new Date();
    this.startTime = new Date(end.getTime() - DAY_MS).toISOString();
    this.endTime = end.toISOString();
  }
}
