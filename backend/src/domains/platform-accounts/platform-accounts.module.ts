import { Module } from '@nestjs/common';
import { PlatformAuthModule } from '@/domains/platform-auth/platform-auth.module';
import { PlatformAccountsController } from './platform-accounts.controller';
import { PlatformAccountsService } from './platform-accounts.service';

@Module({
  imports: [PlatformAuthModule],
  controllers: [PlatformAccountsController],
  providers: [PlatformAccountsService],
})
export class PlatformAccountsModule {}
