import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './strategies/jwt.strategy';
import { UsersModule } from '../users/users.module';
import { CryptoKeysModule } from './services/crypto-keys.module';
import { LoginThrottleService } from './services/login-throttle.service';
import { SaasModule } from '@/domains/saas/saas.module';
import { SystemLogsModule } from '@/domains/system-logs/system-logs.module';

@Module({
  imports: [
    UsersModule,
    SaasModule,
    SystemLogsModule,
    CryptoKeysModule,
    PassportModule,
    JwtModule.register({
      secret: process.env.JWT_SECRET || 'your-secret-key',
      signOptions: { expiresIn: '7d' },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy, LoginThrottleService],
  exports: [AuthService],
})
export class AuthModule {}
