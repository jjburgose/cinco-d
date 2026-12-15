import type { NextConfig } from 'next';

const backendPort = process.env.BACKEND_PORT || '4100';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@cincod/shared-types', '@cincod/shared-validation'],
  async rewrites() {
    // En desarrollo local (sin Apache), Next.js enruta /api/* hacia NestJS (:4100)
    // En producción, Apache 2.4 intercepta /api/* directamente antes de Next.js.
    if (process.env.NODE_ENV === 'production') {
      return [];
    }
    return [
      {
        source: '/api/:path*',
        destination: `http://127.0.0.1:${backendPort}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
