import type { NextConfig } from 'next';

/* This site shows the pages from the main public/ folder and passes everything else to the Vidyenzo server at API_URL. */
const API_URL = (process.env.API_URL || (process.env.VERCEL ? '' : 'http://127.0.0.1:4600')).trim().replace(/\/+$/, '');
if (!API_URL) console.warn('\nWARNING: API_URL is not set, so nobody can sign in. Add it in Vercel under Settings, Environment Variables, then redeploy.\n');
else if (!/^https?:\/\//.test(API_URL)) throw new Error(`API_URL must start with https://. It is now "${API_URL}".`);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return {
      beforeFiles: [{ source: '/', destination: '/index.html' }],
      afterFiles: API_URL ? ['api', 'files', 'print', 'verify'].map(p => ({ source: `/${p}/:path*`, destination: `${API_URL}/${p}/:path*` })) : [],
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
