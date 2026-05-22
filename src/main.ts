import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Logger, ValidationPipe } from '@nestjs/common';
import * as cookieParser from 'cookie-parser';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.use(cookieParser());

  app.useGlobalPipes(new ValidationPipe());

  app.enableCors({
    origin: true,
    credentials: true,
  });

  const port = Number(process.env.PORT) || 8000;
  const host = process.env.BASE_HOST || '0.0.0.0';
  await app.listen(port, host);

  new Logger('Bootstrap').log(`Listening on http://${host}:${port}/graphql`);
}
bootstrap();
