import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger as NestLogger } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { AppConfig } from './core/config/app-config.js';

async function bootstrap(): Promise<void> {
  // AppConfig validates the environment on construction; a bad env aborts startup here.
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const config = app.get(AppConfig);

  app.useLogger(app.get(Logger));
  configureApp(app, config);
  app.enableShutdownHooks();
  // Shows how the client IP (rate limits, audit) is resolved; behind one Nginx it must say 1.
  new NestLogger('Bootstrap').log(
    `TRUST_PROXY=${config.get('TRUST_PROXY')}: client IP = ${
      config.get('TRUST_PROXY') > 0
        ? `X-Forwarded-For, ${config.get('TRUST_PROXY')} trusted proxy hop(s)`
        : 'socket address (X-Forwarded-For ignored)'
    }; CORS origins: ${config.corsOrigins.join(', ')}`,
  );
  if (config.get('PASSWORD_POLICY') === 'relaxed') {
    new NestLogger('Bootstrap').warn(
      'WARNING: PASSWORD_POLICY=relaxed (TESTING MODE): any password of 6+ characters is ' +
        'accepted for tenant and platform users. Set PASSWORD_POLICY=strict before real data.',
    );
  }

  await app.listen(config.get('PORT'));
}

bootstrap().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
