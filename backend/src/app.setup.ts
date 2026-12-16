import { RequestMethod, VersioningType, type INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AppConfig } from './core/config/app-config.js';

/** HTTP settings shared by the real server and the end-to-end tests. */
export function configureApp(app: INestApplication, config: AppConfig): void {
  const express = app as NestExpressApplication;
  // Behind N reverse proxies (Nginx = 1), req.ip is the address the outermost trusted proxy saw,
  // i.e. the real client (the right-most untrusted X-Forwarded-For entry). Rate limits and audit
  // rows use req.ip. 0 = no proxy: req.ip is the socket address and X-Forwarded-For is ignored.
  const proxies = config.get('TRUST_PROXY');
  if (proxies > 0) express.set('trust proxy', proxies);

  // The platform API (/platform-api/v1/...) is a separate API, outside the tenant /api prefix.
  app.setGlobalPrefix('api', {
    exclude: [{ path: 'platform-api/{*path}', method: RequestMethod.ALL }],
  });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.use(cookieParser());
  // Uploads are sent as the raw file body (Content-Type: application/octet-stream), max 2 MB.
  express.useBodyParser('raw', { type: 'application/octet-stream', limit: '2mb' });
  // The refresh cookie only works with credentialed CORS, which needs explicit origins: exactly
  // the tenant app (APP_URL) and the platform app (PLATFORM_ORIGIN).
  app.enableCors({
    origin: config.corsOrigins,
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  });
}
