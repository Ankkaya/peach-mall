import '../load-env';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from '../src/app.module';
import { CatalogModule } from '../src/domains/catalog/catalog.module';
import { InventoryModule } from '../src/domains/inventory/inventory.module';
import { FulfillmentModule } from '../src/domains/fulfillment/fulfillment.module';
import { MallModule } from '../src/applications/mall/mall.module';
import { applyManagementResponseSchemas } from '../src/domains/management-response.schemas';

async function main() {
  const output = resolve(process.cwd(), process.argv[2] || '../frontend/src/api/openapi.management.json');
  const app = await NestFactory.create(AppModule, { logger: false, preview: true });
  const config = new DocumentBuilder()
    .setTitle('Peach Mall Management Business API')
    .setDescription('商品、库存采购、销售履约和外设管理契约')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config, {
    include: [CatalogModule, InventoryModule, FulfillmentModule, MallModule],
    deepScanRoutes: true,
  });
  applyManagementResponseSchemas(document);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  await app.close();
  process.stdout.write(`Management OpenAPI written to ${output}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack || error.message : String(error)}\n`);
  process.exitCode = 1;
});
