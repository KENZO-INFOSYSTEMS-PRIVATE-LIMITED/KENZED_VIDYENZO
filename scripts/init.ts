/* Creates an empty production database with one administrator.  Usage: node dist/scripts/init.js admin@college.edu "College name" */
const [, , email, name] = process.argv;
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '') || !name) {
  console.error('Usage: node dist/scripts/init.js admin@college.edu "College name"\nSet VIDYENZO_DATA to choose the data folder.');
  process.exit(1);
}
import { val } from '../src/core/db';
if (val('SELECT 1 FROM users')) {
  console.error('This data folder already has a database. Set VIDYENZO_DATA to a new, empty folder. Nothing was changed.');
  process.exit(1);
}
import { createInstitute } from '../src/db/seed';
const u = createInstitute(email, name);
console.log(`Database ready.\nSign in as ${u.username} with the one-time password: ${u.password}\nYou will be asked to choose a new one.`);
