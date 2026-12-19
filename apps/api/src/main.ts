import 'reflect-metadata';
import fastifyCookie from '@fastify/cookie';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { loadEnv } from '@ws/config';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ bodyLimit: 2 * 1024 * 1024, trustProxy: true }),
  );

  // Завантаження файлів іде потоком (application/octet-stream) — без буферизації в пам'яті.
  app
    .getHttpAdapter()
    .getInstance()
    .addContentTypeParser('application/octet-stream', (_req, payload, done) => done(null, payload));

  await app.register(fastifyCookie);

  const appOrigin = new URL(env.APP_URL).origin;
  app.enableCors({
    // У розробці дозволяємо будь-яке джерело (телефон у локальній мережі).
    origin: (origin, cb) =>
      cb(null, env.NODE_ENV !== 'production' || !origin || origin === appOrigin),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  app.setGlobalPrefix('api/v1');
  app.useWebSocketAdapter(new IoAdapter(app));
  app.enableShutdownHooks();

  await app.listen(env.API_PORT, '0.0.0.0');
  new Logger('API').log(`http://localhost:${env.API_PORT}/api/v1`);
}

void bootstrap();
