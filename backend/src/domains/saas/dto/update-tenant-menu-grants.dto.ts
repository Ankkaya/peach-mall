import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayUnique, IsArray, IsInt, Min } from 'class-validator';

export class UpdateTenantMenuGrantsDto {
  @ApiProperty({ example: [1, 10, 100], description: '授予租户的系统功能/按钮 ID 列表', type: [Number] })
  @IsArray()
  @ArrayUnique()
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  menuIds: number[];
}
