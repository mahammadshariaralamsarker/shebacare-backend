import 'dotenv/config';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import helmet from 'helmet';

async function bootstrap() {
  // rawBody: true keeps the untouched request body, which Stripe webhook
  // signature verification needs (it must hash the exact bytes Stripe sent).
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.use(helmet());
  (app.getHttpAdapter().getInstance() as any).set?.('trust proxy', 1);

  // The Next.js frontend runs on another origin, so allow it explicitly.
  app.enableCors({
    origin: (process.env.CLIENT_URL || 'http://localhost:3000').split(',').map((s) => s.trim()),
    credentials: true,
  });

  // DTO validation on every request: strip unknown fields, reject bad input.
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

  const port = process.env.PORT || 5000;
  await app.listen(port, '0.0.0.0');
  console.log(`Backend running on http://localhost:${port}`);
}
bootstrap();
