import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@cincod/shared-types', '@cincod/shared-validation'],
};

export default nextConfig;
