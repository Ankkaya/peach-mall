import { IsIn, IsISO8601, Matches } from 'class-validator';

export class RequestLogExportDto {
  @IsIn(['operation', 'login-security', 'access', 'backend-error', 'frontend-error', 'job', 'alert'])
  logType: string;

  @IsISO8601({ strict: true })
  @Matches(/T/)
  startTime: string;

  @IsISO8601({ strict: true })
  @Matches(/T/)
  endTime: string;
}
