import { IsISO8601, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class FrontendErrorEventDto {
  @IsString()
  @Matches(/^[a-f0-9]{64}$/i)
  fingerprint!: string;

  @IsString()
  @MaxLength(2000)
  message!: string;

  @IsOptional()
  @IsString()
  @MaxLength(16_384)
  stack?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  route?: string;

  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/)
  buildVersion!: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  browser?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  requestId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-f0-9]{32}$/i)
  traceId?: string;

  @IsISO8601({ strict: true })
  occurredAt!: string;
}
