import 'dotenv/config';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  // rawBody: true keeps the untouched request body, which Stripe webhook
  // signature verification needs (it must hash the exact bytes Stripe sent).
  const app = await NestFactory.create(AppModule, { rawBody: true });

  // The Next.js frontend runs on another origin, so allow it explicitly.
  app.enableCors({
    origin: process.env.CLIENT_URL ? process.env.CLIENT_URL.split(',') : true,
    credentials: true,
  });

  // DTO validation on every request: strip unknown fields, reject bad input.
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

  const port = process.env.PORT || 5000;
  await app.listen(port);
  console.log(`Backend running on http://localhost:${port}`);
}
bootstrap();
