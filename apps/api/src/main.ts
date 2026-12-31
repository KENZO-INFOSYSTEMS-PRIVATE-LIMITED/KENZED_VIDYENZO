import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { json } from 'express';
import { AppModule } from './app.module';
import { ALLOW_DEMO, DATA_IS_TEMPORARY, HOST, LOOPBACK, MAX_JSON_BYTES, PORT } from './config/app.config';
import { DatabaseService } from './database/database.service';
import { SeedService } from './database/seed.service';
import { securityHeadersMiddleware } from './common/security-headers.middleware';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bodyParser: false, logger: ['error', 'warn'] });

  const db = app.get(DatabaseService);
  if (!db.val('SELECT 1 FROM users')) {
    const email = process.env.ADMIN_EMAIL || '', name = process.env.INSTITUTE_NAME || '';
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && name) {
      const u = app.get(SeedService).createInstitute(email, name);
      console.log(`Created ${name}. Sign in as ${u.username} with the one-time password: ${u.password}`);
    } else if (LOOPBACK || ALLOW_DEMO) {
      console.log('Creating the demo institute...');
      app.get(SeedService).seed();
    } else {
      console.error('The database is empty. Set ADMIN_EMAIL and INSTITUTE_NAME, then start again to create your institute.');
      await app.close();
      process.exit(1);
    }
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

  if (DATA_IS_TEMPORARY) console.warn('WARNING: no volume is attached, so every record and upload is lost at the next deploy. Attach a volume to this service.');
  await app.listen(PORT, HOST);
  console.log(`Vidyenzo API (NestJS) is running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
}

bootstrap();
