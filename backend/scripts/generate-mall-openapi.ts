import '../load-env';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from '../src/app.module';
import { MallModule } from '../src/applications/mall/mall.module';

async function main() {
  const output = resolve(process.cwd(), process.argv[2] || '../mobile/src/api/openapi.mall.json');
  // Preview mode builds Nest's module graph for Swagger without instantiating
  // Redis, Prisma, schedulers, or other runtime infrastructure.
  const app = await NestFactory.create(AppModule, { logger: false, preview: true });
  const config = new DocumentBuilder()
    .setTitle('Peach Mall Customer API')
    .setDescription('Customer 商城客户端与微信回调契约')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config, {
    include: [MallModule],
    deepScanRoutes: true,
  });
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  await app.close();
  process.stdout.write(`Mall OpenAPI written to ${output}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack || error.message : String(error)}\n`);
  process.exitCode = 1;
});
