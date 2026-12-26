import { execSync } from 'node:child_process';
import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { heartPwa } from './build/heartPwaPlugin';

// Subtle UTC timestamp + short git SHA so any device can verify which build is live
const sha = (() => {
  try {
    return execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    return 'local';
  }
})();
const buildStamp = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · ${sha}`;

export default defineConfig(() => {
  return {
    // GitHub Pages serves under /<repo-name>/ via BASE_PATH; locally defaults to '/'
    base: process.env.BASE_PATH ?? process.env.VITE_BASE_PATH ?? '/',
    define: {
      __BUILD_STAMP__: JSON.stringify(buildStamp),
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      allowedHosts: true as const,
    },
    plugins: [react(), heartPwa({ sha })],
    worker: {
      format: 'es',
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      target: 'es2022',
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('three') || id.includes('@react-three')) return 'vendor-three';
            if (id.includes('recharts') || id.includes('d3-')) return 'vendor-charts';
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('react-dom') || id.includes('/react/')) return 'vendor-react';
            return undefined;
          },
        },
      },
    },
  };
});
