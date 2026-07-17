import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { CryptoKeysModule } from '../auth/services/crypto-keys.module';
import { PlatformAuthController } from './platform-auth.controller';
import { PlatformAuthService } from './platform-auth.service';
import { PlatformJwtStrategy } from './strategies/platform-jwt.strategy';
import { PlatformPermissionsGuard } from './guards/platform-permissions.guard';

@Module({
  imports: [
    CryptoKeysModule,
    PassportModule,
    JwtModule.register({
      secret: process.env.JWT_SECRET || 'your-secret-key',
      signOptions: { expiresIn: '7d' },
    }),
  ],
  controllers: [PlatformAuthController],
  providers: [PlatformAuthService, PlatformJwtStrategy, PlatformPermissionsGuard],
  exports: [PlatformAuthService, PlatformPermissionsGuard],
})
export class PlatformAuthModule {}
