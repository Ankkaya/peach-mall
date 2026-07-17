import { IsOptional, IsString, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class LoginDto {
  @ApiProperty({
    example: 'tenant_demo',
    description: '租户公开编码；multi 模式必填，single 模式忽略',
  })
  @IsOptional()
  @IsString()
  @Matches(/^[a-zA-Z0-9_-]{2,64}$/)
  tenantCode?: string;

  @ApiProperty({
    example: 'admin',
    description: '用户名',
  })
  @IsString()
  username: string;

  @ApiProperty({
    description: '密码（前端使用 /auth/public-key 返回的 RSA 公钥加密后的 base64 字符串）',
    example: 'kJx9aB2c... (RSA-PKCS1 cipher base64)',
  })
  @IsString()
  password: string;
}
