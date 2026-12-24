import type { NextConfig } from 'next';

const apiUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  // The browser only talks to this origin; API calls are proxied so session cookies stay first-party.
  // `fallback` so route handlers under app/api (the streaming upload route) win over the proxy, which
  // buffers request bodies and cuts them at 10 MB.
  async rewrites() {
    return {
      beforeFiles: [],
      afterFiles: [],
      fallback: [{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }],
    };
  },
};

export default nextConfig;
