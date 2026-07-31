import { IsString, MaxLength, MinLength } from 'class-validator';

export class RequestLogRestoreDto {
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason: string;
}
