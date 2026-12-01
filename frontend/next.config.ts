import type { NextConfig } from 'next';

const backend = process.env.BACKEND_URL ?? 'http://127.0.0.1:4000';

const nextConfig: NextConfig = {
  // Same-origin proxy to the NestJS API: no CORS, and the browser never needs the API's address.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${backend}/:path*` }];
  },
  async headers() {
    return [
      // Private booking pages must not leak the token via Referer or be cached/indexed.
      { source: '/b/:token*', headers: [
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        { key: 'Cache-Control', value: 'no-store' },
      ] },
    ];
  },
};
export default nextConfig;
