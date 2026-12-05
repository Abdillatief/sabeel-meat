import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  // Loads .env / .env.local (including SERVER-ONLY keys, used only for the proxy).
  const env = loadEnv(mode, process.cwd(), '');
  const tokenPort = String(env.LIVEKIT_TOKEN_PORT || '').trim();
  const livekitProxy = /^\d+$/.test(tokenPort)
    ? {
        '/api/livekit': {
          target: `http://127.0.0.1:${tokenPort}`,
          changeOrigin: true,
        },
      }
    : undefined;

  // Cloudflare edge/browser caches treat immutable assets as permanent. If a
  // deploy ever caches a bad response for a hashed filename, reusing that
  // filename would keep the broken version alive even after a fix. A fresh
  // build stamp makes every deployment's asset URLs new, while the content
  // hash still keeps files stable within a single build.
  const deployStamp = process.env.SABEEL_BUILD_STAMP || Date.now().toString(36);

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      proxy: livekitProxy,
    },
    build: {
      rollupOptions: {
        output: {
          assetFileNames: `assets/[name]-${deployStamp}-[hash][extname]`,
          chunkFileNames: `assets/[name]-${deployStamp}-[hash].js`,
          entryFileNames: `assets/[name]-${deployStamp}-[hash].js`,
        },
      },
    },
  };
});
