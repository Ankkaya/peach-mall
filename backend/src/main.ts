import '../load-env';
import { telemetry } from './telemetry';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { AuthModule } from './domains/auth/auth.module';
import { DictionariesModule } from './domains/dictionaries/dictionaries.module';
import { MenusModule } from './domains/menus/menus.module';
import { RolesModule } from './domains/roles/roles.module';
import { SystemLogsModule } from './domains/system-logs/system-logs.module';
import { SystemSettingsModule } from './domains/system-settings/system-settings.module';
import { UploadRecordsModule } from './domains/upload-records/upload-records.module';
import { UsersModule } from './domains/users/users.module';
import { PlatformAuthModule } from './domains/platform-auth/platform-auth.module';
import { PlatformAccountsModule } from './domains/platform-accounts/platform-accounts.module';
import { SaasModule } from './domains/saas/saas.module';
import { MallModule } from './applications/mall/mall.module';
import { CatalogModule } from './domains/catalog/catalog.module';
import { InventoryModule } from './domains/inventory/inventory.module';
import { FulfillmentModule } from './domains/fulfillment/fulfillment.module';
import { applyManagementResponseSchemas } from './domains/management-response.schemas';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { GlobalExceptionFilter } from './common/observability/global-exception.filter';
import { CoreExceptionFilter } from './common/observability/core-exception.filter';
import { PlatformPrismaService } from './infrastructure/prisma/platform-prisma.service';
import { TenancyConfigService } from './common/tenant/tenancy-config.service';
import { StructuredLoggerService } from './common/observability/structured-logger.service';
import { PlatformLogsModule } from './domains/platform-logs/platform-logs.module';
import { PlatformLogsCoreModule } from './domains/platform-logs/platform-logs-core.module';
import { PlatformLogsFullModule } from './domains/platform-logs/platform-logs-full.module';
import { SystemLogsCoreModule } from './domains/system-logs/system-logs-core.module';
import { SystemLogsFullModule } from './domains/system-logs/system-logs-full.module';
import {
  getObservabilityMode,
  type ObservabilityMode,
} from './common/observability/observability-mode';

function isTruthyEnv(value: string | undefined, defaultValue = false): boolean {
  if (value === undefined || value === '') {
    return defaultValue;
  }

  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function parseCorsOrigins(value: string | undefined): string[] {
  return (value || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function assertRequiredEnv(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    throw new Error(`缺少必填环境变量 ${name}`);
  }

  return value;
}

function assertSafeSecret(name: string, minLength = 32): void {
  const value = assertRequiredEnv(name);
  const weakValues = ['CHANGE_ME', 'your-secret-key', 'your-super-secret-jwt-key-change-in-production'];

  if (weakValues.some((weakValue) => value.includes(weakValue)) || value.length < minLength) {
    throw new Error(`${name} 不安全：请配置长度至少 ${minLength} 位的真实随机密钥`);
  }
}

function validateRuntimeEnv(observabilityMode: ObservabilityMode): void {
  const nodeEnv = process.env.NODE_ENV || 'development';
  if (!['production', 'staging'].includes(nodeEnv)) {
    return;
  }

  assertRequiredEnv('DATABASE_URL');
  assertRequiredEnv('FILE_BASE_URL');
  assertRequiredEnv('REDIS_PASSWORD');
  assertRequiredEnv('MINIO_ACCESS_KEY');
  assertRequiredEnv('MINIO_SECRET_KEY');
  assertRequiredEnv('CORS_ORIGINS');
  assertSafeSecret('FILE_PROXY_SIGNING_SECRET');
  assertSafeSecret('JWT_SECRET');
  assertSafeSecret('JWT_REFRESH_SECRET');
  if (observabilityMode === 'full') {
    assertSafeSecret('LOG_EXPORT_DOWNLOAD_SECRET');
  }
}

export function swaggerObservabilityModules(mode: ObservabilityMode) {
  return mode === 'full'
    ? [PlatformLogsModule, PlatformLogsFullModule, SystemLogsModule, SystemLogsFullModule]
    : [PlatformLogsCoreModule, SystemLogsCoreModule];
}

async function bootstrap() {
  const observabilityMode = getObservabilityMode();
  validateRuntimeEnv(observabilityMode);

  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    rawBody: true,
  });
  app.useLogger(app.get(StructuredLoggerService));
  app.flushLogs();

  const logger = new Logger('Bootstrap');
  logger.log('========================================');
  logger.log(`🔭 可观测性模式: ${observabilityMode}`);
  logger.log('🚀 应用程序启动中...');
  logger.log('========================================');

  // 打印数据库连接信息（隐藏密码）
  const dbUrl = process.env.DATABASE_URL;
  if (dbUrl) {
    const maskedUrl = dbUrl.replace(/\/\/[^:]+:[^@]+@/, '//***:***@');
    logger.log(`📡 数据库地址: ${maskedUrl}`);
  } else {
    logger.error('❌ 未配置 DATABASE_URL 环境变量，请检查 backend/.env、.env.development 或系统环境变量');
  }

  const tenancyConfig = app.get(TenancyConfigService);
  logger.log(
    tenancyConfig.isSingle()
      ? `🏢 租户模式: single（固定租户 ${tenancyConfig.defaultTenantId}）`
      : '🏢 租户模式: multi',
  );

  const corsOrigins = parseCorsOrigins(process.env.CORS_ORIGINS);
  if (corsOrigins.length > 0) {
    app.enableCors({ origin: corsOrigins, credentials: true });
    logger.log(`🌐 CORS 白名单: ${corsOrigins.join(', ')}`);
  } else {
    app.enableCors();
    logger.warn('⚠️ CORS_ORIGINS 未配置，当前允许所有来源');
  }

  // 全局验证管道
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    transform: true,
  }));

  // 全局响应拦截器
  app.useGlobalInterceptors(new TransformInterceptor());

  // 全局异常过滤器
  app.useGlobalFilters(
    observabilityMode === 'full'
      ? app.get(GlobalExceptionFilter)
      : app.get(CoreExceptionFilter),
  );

  const enableSwagger = isTruthyEnv(process.env.ENABLE_SWAGGER, process.env.NODE_ENV !== 'production');
  if (enableSwagger) {
    const config = new DocumentBuilder()
      .setTitle('Platform Template API')
      .setDescription('后台管理平台基座模板接口文档')
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, config, {
      include: [
        AuthModule,
        PlatformAuthModule,
        PlatformAccountsModule,
        SaasModule,
        CatalogModule,
        InventoryModule,
        FulfillmentModule,
        MallModule,
        DictionariesModule,
        UsersModule,
        RolesModule,
        MenusModule,
        SystemSettingsModule,
        UploadRecordsModule,
        ...swaggerObservabilityModules(observabilityMode),
      ],
      deepScanRoutes: true,
    });
    applyManagementResponseSchemas(document);

    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: {
        persistAuthorization: true,
      },
    });
  }

  // 获取平台数据边界，确保底层数据库连接已成功初始化。
  app.get(PlatformPrismaService);

  const port = process.env.PORT || 3001;
  await app.listen(port);

  let shutdownStarted = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shutdownStarted) {
      return;
    }
    shutdownStarted = true;
    logger.log(`收到 ${signal}，正在优雅关闭应用`);

    try {
      await app.close();
    } catch (error) {
      logger.error('应用关闭失败', error);
      process.exitCode = 1;
    }
    try {
      await telemetry.shutdown();
    } catch (error) {
      logger.error('遥测关闭失败', error);
      process.exitCode = 1;
    }
  };
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));

  logger.log('========================================');
  logger.log('✅ 应用程序启动成功！');
  logger.log('========================================');
  logger.log(`🌐 API 服务地址: http://localhost:${port}`);
  if (enableSwagger) {
    logger.log(`📖 Swagger 文档: http://localhost:${port}/api/docs`);
  } else {
    logger.log('📖 Swagger 文档: 已禁用');
  }
  logger.log('========================================');
}
void bootstrap().catch(async (error) => {
  const logger = new Logger('Bootstrap');
  logger.error('应用启动失败', error);
  try {
    await telemetry.shutdown();
  } catch (shutdownError) {
    logger.error('遥测关闭失败', shutdownError);
  }
  process.exitCode = 1;
});
