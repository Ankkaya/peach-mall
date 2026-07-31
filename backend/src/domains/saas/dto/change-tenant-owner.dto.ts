import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';

export class ChangeTenantOwnerDto {
  @ApiProperty({ example: 42, description: '新的租户所有者用户 ID' })
  @IsInt()
  @Min(1)
  ownerUserId!: number;
}
