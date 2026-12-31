/* Creates an empty production database with one administrator.  Usage: node dist/scripts/init.js admin@college.edu "College name" */
const [, , email, name] = process.argv;
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '') || !name) {
  console.error('Usage: node dist/scripts/init.js admin@college.edu "College name"\nDATABASE_URL must point to an empty PostgreSQL database.');
  process.exit(1);
}
import { val } from '../src/core/db';
if (val('SELECT 1 FROM users')) {
  console.error('This database already has users in it. Nothing was changed.');
  process.exit(1);
}
import { createInstitute } from '../src/db/seed';
const u = createInstitute(email, name);
console.log(`Database ready.\nSign in as ${u.username} with the one-time password: ${u.password}\nYou will be asked to choose a new one.`);
