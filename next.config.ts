import createNextIntlPlugin from 'next-intl/plugin';
import type { NextConfig } from 'next';

const config: NextConfig = {
  poweredByHeader: false,
  compress: true,
  // Keep navigated-away segments warm briefly so bouncing between list and detail
  // doesn't re-fetch every time on a slow free-tier host.
  experimental: { staleTimes: { dynamic: 30, static: 180 }, serverActions: { bodySizeLimit: '3mb' } },
  async headers() {
    return [{ source: '/(.*)', headers: [
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'same-origin' },
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
    ] }];
  },
};

export default createNextIntlPlugin('./src/i18n.ts')(config);
