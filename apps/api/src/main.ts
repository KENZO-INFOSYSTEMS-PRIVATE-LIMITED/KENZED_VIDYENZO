import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { json } from 'express';
import { AppModule } from './app.module';
import { ALLOW_DEMO, HOST, LOOPBACK, MAX_JSON_BYTES, PORT } from './config/app.config';
import { DatabaseService } from './database/database.service';
import { SeedService } from './database/seed.service';
import { securityHeadersMiddleware } from './common/security-headers.middleware';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bodyParser: false, logger: ['error', 'warn'] });

  const db = app.get(DatabaseService);
  if (!db.val('SELECT 1 FROM users')) {
    console.log('Creating the demo institute...');
    app.get(SeedService).seed();
  }
  if (db.setting('demo') === '1' && !LOOPBACK && !ALLOW_DEMO) {
    console.error('This database holds demo logins with a published password, so it only runs on this computer.\nCreate a real database with "npm run init", or set ALLOW_DEMO=1 to accept the risk.');
    await app.close();
    process.exit(1);
  }

  app.use(securityHeadersMiddleware);
  app.use((req: any, res: any, next: any) => {
    if (req.path === '/api/upload') return next();
    json({ limit: MAX_JSON_BYTES })(req, res, (err: any) => {
      if (err) {
        if (err.type === 'entity.too.large') {
          res.setHeader('Connection', 'close');
          return res.status(413).json({ error: `That is too large. The limit is ${Math.round(MAX_JSON_BYTES / 1048576)} MB.` });
        }
        return res.status(400).json({ error: 'That request could not be read.' });
      }
      next();
    });
  });

  await app.listen(PORT, HOST);
  console.log(`Vidyenzo API (NestJS) is running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
}

bootstrap();
