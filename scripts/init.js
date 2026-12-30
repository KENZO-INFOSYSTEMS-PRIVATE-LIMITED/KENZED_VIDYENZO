'use strict';
/* Creates an empty production database with one administrator.  Usage: node scripts/init.js admin@college.edu "College name" */
const [, , email, name] = process.argv;
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '') || !name) {
  console.error('Usage: node scripts/init.js admin@college.edu "College name"\nSet VIDYENZO_DATA to choose the data folder.');
  process.exit(1);
}
const { val, tx, setSetting } = require('../src/core/db');
if (val('SELECT 1 FROM users')) {
  console.error('This data folder already has a database. Set VIDYENZO_DATA to a new, empty folder. Nothing was changed.');
  process.exit(1);
}
const { base } = require('../src/db/seed');
const { createUser } = require('../src/core/auth');
const u = tx(() => {
  base();
  setSetting('institute_name', name);
  return createUser({ username: email, name: 'Administrator', role: 'admin' });
});
console.log(`Database ready.\nSign in as ${u.username} with the one-time password: ${u.password}\nYou will be asked to choose a new one.`);
