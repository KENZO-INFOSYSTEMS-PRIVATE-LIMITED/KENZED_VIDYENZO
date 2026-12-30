import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { DatabaseService } from '../database/database.service';
import { SeedService } from '../database/seed.service';
import { AuthService } from '../modules/auth/auth.service';

async function run(): Promise<void> {
  const [, , email, name] = process.argv;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '') || !name) {
    console.error('Usage: npm run init -- admin@college.edu "College name"\nSet VIDYENZO_DATA to choose the data folder.');
    process.exit(1);
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const db = app.get(DatabaseService);
  if (db.val('SELECT 1 FROM users')) {
    console.error('This data folder already has a database. Set VIDYENZO_DATA to a new, empty folder. Nothing was changed.');
    await app.close();
    process.exit(1);
  }

  const seed = app.get(SeedService);
  const auth = app.get(AuthService);
  const u = db.tx(() => {
    seed.base();
    db.setSetting('institute_name', name);
    return auth.createUser({ username: email, name: 'Administrator', role: 'admin' });
  });
  await app.close();
  console.log(`Database ready.\nSign in as ${u.username} with the one-time password: ${u.password}\nYou will be asked to choose a new one.`);
}

run();
