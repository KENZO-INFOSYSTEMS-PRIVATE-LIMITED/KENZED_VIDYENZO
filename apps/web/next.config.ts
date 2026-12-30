import type { NextConfig } from 'next';

const API_URL = process.env.API_URL || 'http://127.0.0.1:4600';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${API_URL}/api/:path*` },
      { source: '/files/:path*', destination: `${API_URL}/files/:path*` },
      { source: '/print/:path*', destination: `${API_URL}/print/:path*` },
      { source: '/verify/:path*', destination: `${API_URL}/verify/:path*` },
    ];
  },
};

export default nextConfig;
