'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { HTTPS, PUBLIC, STATIC_MIME, SECURITY_HEADERS, MAX_JSON_BYTES } = require('../config');
const { Fail, fail } = require('./errors');

const send = (res, status, body, type = 'application/json; charset=utf-8', extra = {}) => {
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
};

const cookie = (t, age) => ({
  'Set-Cookie': `vz=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${HTTPS ? '; Secure' : ''}`,
});

function readBody(req, max) {
  return new Promise((ok, no) => {
    const chunks = [];
    let n = 0;
    req.on('data', d => {
      n += d.length;
      if (n > max) {
        no(new Fail(413, `That is too large. The limit is ${Math.round(max / 1048576)} MB.`));
        req.pause();
      } else {
        chunks.push(d);
      }
    });
    req.on('end', () => ok(Buffer.concat(chunks)));
    req.on('error', no);
  });
}

async function readJson(req) {
  if (!/^application\/json/.test(req.headers['content-type'] || '')) fail('Send JSON.', 415);
  try {
    const b = JSON.parse((await readBody(req, MAX_JSON_BYTES)).toString() || '{}');
    if (b && typeof b === 'object') return b;
  } catch (e) {
    if (e instanceof Fail) throw e;
  }
  fail('That request could not be read.');
}

const csvCell = v => {
  v = v ?? '';
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(v)) v = "'" + v;
  return `"${String(v).replace(/"/g, '""')}"`;
};

function serveStatic(res, pathname) {
  const f = path.join(PUBLIC, pathname === '/' ? 'index.html' : pathname);
  if (!f.startsWith(PUBLIC + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) {
    return send(res, 404, 'Not found', 'text/plain');
  }
  return send(res, 200, fs.readFileSync(f), STATIC_MIME[path.extname(f)] || 'application/octet-stream', { 'Cache-Control': 'no-cache' });
}

module.exports = { send, cookie, readBody, readJson, csvCell, serveStatic };
