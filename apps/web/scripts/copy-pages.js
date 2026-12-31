/* The portal has one set of pages, in the main public/ folder. They are copied here at build time so this site never differs from the server's own. */
const fs = require('node:fs');
const path = require('node:path');
const from = path.join(__dirname, '..', '..', '..', 'public'), to = path.join(__dirname, '..', 'public');
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(from, to, { recursive: true });
console.log('Portal pages copied.');
