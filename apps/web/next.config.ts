import path from 'node:path';
import { config as loadDotenv } from 'dotenv';
import type { NextConfig } from 'next';

// Змінні оточення лежать в одному .env у корені монорепо.
const repoRoot = path.resolve(__dirname, '../..');
loadDotenv({ path: path.join(repoRoot, '.env'), quiet: true });

const apiUrl = process.env.INTERNAL_API_URL || process.env.API_URL || 'http://localhost:3001';

const nextConfig: NextConfig = {
  output: 'standalone',
  // Перевірна збірка поруч із запущеним dev-сервером: NEXT_DIST_DIR=.next-check
  distDir: process.env.NEXT_DIST_DIR || '.next',
  outputFileTracingRoot: repoRoot,
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false, // індикатор Next закриває нижню панель пульта
  // У розробці web (:3000) проксіює REST до API; у продакшені це робить Caddy.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }];
  },
  async headers() {
    return [{ source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] }];
  },
};

export default nextConfig;
