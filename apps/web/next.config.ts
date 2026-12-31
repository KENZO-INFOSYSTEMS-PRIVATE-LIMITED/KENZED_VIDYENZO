import type { NextConfig } from 'next';

/* This site shows the pages from the main public/ folder and passes everything else to the Vidyenzo server.
   On Vercel that is the Railway server below, unless API_URL names another one. */
const RAILWAY_SERVER = 'https://vidyenzoapi-production.up.railway.app';

function serverAddress(): string {
  let a = (process.env.API_URL || '').trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '');
  if (!process.env.VERCEL) return a || 'http://127.0.0.1:4600';
  if (a && !/^https?:\/\//.test(a)) a = 'https://' + a; // often pasted without it
  let u: URL | null = null;
  try { u = new URL(a); } catch { /* empty or not an address */ }
  if (u && u.hostname.includes('.') && !/\.internal$|\.vercel\.app$|^127\.|^railway\.(com|app)$/.test(u.hostname)) return u.origin;
  if (a) console.warn(`API_URL "${a}" is not a public server address, so ${RAILWAY_SERVER} is used instead.`);
  return RAILWAY_SERVER;
}
const API_URL = serverAddress();
console.log('Vidyenzo server: ' + API_URL);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return {
      beforeFiles: [{ source: '/', destination: '/index.html' }],
      afterFiles: ['api', 'files', 'print', 'verify'].map(p => ({ source: `/${p}/:path*`, destination: `${API_URL}/${p}/:path*` })),
      fallback: [],
    };
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        { key: 'Referrer-Policy', value: 'same-origin' },
      ],
    }];
  },
};

export default nextConfig;
