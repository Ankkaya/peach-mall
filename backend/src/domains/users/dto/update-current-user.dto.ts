import { IsEmail, IsOptional, IsString } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateCurrentUserDto {
  @ApiPropertyOptional({ example: 'user@example.com', description: '当前用户邮箱' })
  @IsEmail()
  @IsOptional()
  email?: string;

  @ApiPropertyOptional({ example: '张三', description: '当前用户姓名' })
  @IsString()
  @IsOptional()
  name?: string;
}
