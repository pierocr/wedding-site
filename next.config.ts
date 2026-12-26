// next.config.ts
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

const projectRoot = dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  serverExternalPackages: ['heic-decode', 'ffmpeg-static'],
  outputFileTracingIncludes: { '/api/fotos/completar': ['./node_modules/ffmpeg-static/ffmpeg'], '/dashboard/fotos/procesar': ['./node_modules/ffmpeg-static/ffmpeg'], '/api/cron/video-previews': ['./node_modules/ffmpeg-static/ffmpeg'] },
  allowedDevOrigins: ['192.168.1.20', '192.168.100.88', '192.168.100.94'],
  turbopack: {
    root: projectRoot,
  },
  // No cortes el build por errores de types
  typescript: { ignoreBuildErrors: true },
  images: {
    qualities: [50, 72, 82, 92],
    localPatterns: [
      { pathname: '/**', search: '' },
      { pathname: '/hero/centrodeeventos.webp', search: '?v=20261112' },
    ],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "img.youtube.com",
      },
    ],
  },
};

export default nextConfig;
