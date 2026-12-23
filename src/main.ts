import 'dotenv/config';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';

async function bootstrap() {
  // rawBody: true keeps the untouched request body, which Stripe webhook
  // signature verification needs (it must hash the exact bytes Stripe sent).
  const app = await NestFactory.create(AppModule, { rawBody: true });
  // CSP off so Swagger UI assets/inline scripts can load at /api/docs.
  app.use(helmet({ contentSecurityPolicy: false }));
  (app.getHttpAdapter().getInstance() as any).set?.('trust proxy', 1);

  // The Next.js frontend runs on another origin, so allow it explicitly.
  app.enableCors({
    origin: (process.env.CLIENT_URL || 'http://localhost:3000').split(',').map((s) => s.trim()),
    credentials: true,
  });

  // DTO validation on every request: strip unknown fields, reject bad input.
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

  // Swagger API docs at /api/docs (bearer JWT), /docs redirects there.
  const swaggerConfig = new DocumentBuilder()
    .setTitle('ShebaCare API')
    .setDescription(
      'ShebaCare doctor appointment booking API — auth (email OTP + Google), doctors, appointments, Stripe payments, admin ledger/offers/notices.',
    )
    .setVersion('1.0')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Paste the JWT from /api/auth/login' },
      'access-token',
    )
    .build();
  const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, swaggerDocument, {
    swaggerOptions: { persistAuthorization: true },
  });
  const expressApp = app.getHttpAdapter().getInstance() as any;
  expressApp.get?.('/docs', (_req: any, res: any) => res.redirect('/api/docs'));

  const port = process.env.PORT || 5000;
  await app.listen(port, '0.0.0.0');
  console.log(`Backend running on http://localhost:${port}`);
  console.log(`Swagger docs at http://localhost:${port}/api/docs`);
}
bootstrap();
