import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {build, defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';
import {
  createStandaloneDesktopPackageZip,
  STANDALONE_PACKAGE_FILENAME,
} from './server/standalonePackage.ts';

let pendingDistBuild: Promise<void> | null = null;

async function ensureDistReady(distDir: string): Promise<void> {
  if (fs.existsSync(path.join(distDir, 'index.html'))) {
    return;
  }
  if (!pendingDistBuild) {
    pendingDistBuild = build({logLevel: 'silent'}).then(() => undefined).finally(() => {
      pendingDistBuild = null;
    });
  }
  await pendingDistBuild;
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'biotrack-standalone-dev-api',
        apply: 'serve',
        configureServer(server) {
          server.middlewares.use('/api/health', (_req, res) => {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.end(
              JSON.stringify({
                status: 'ok',
                app: 'BioTrack',
                version: '1.0.0',
                mode: 'development',
                capabilities: {
                  localDiskDb: false,
                  desktopPackage: true,
                },
                timestamp: new Date().toISOString(),
              }),
            );
          });

          server.middlewares.use('/api/download/desktop-package', async (_req, res) => {
            try {
              const distDir = path.resolve(import.meta.dirname, 'dist');
              await ensureDistReady(distDir);
              const zipBytes = createStandaloneDesktopPackageZip(distDir);
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/zip');
              res.setHeader(
                'Content-Disposition',
                `attachment; filename="${STANDALONE_PACKAGE_FILENAME}"`,
              );
              res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
              res.setHeader('Content-Length', String(zipBytes.byteLength));
              res.end(Buffer.from(zipBytes));
            } catch (err) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(
                JSON.stringify({
                  error: err instanceof Error ? err.message : 'Unable to build desktop bundle.',
                }),
              );
            }
          });
        },
      },
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'BioTrack — Biomedical Equipment CMMS',
          short_name: 'BioTrack',
          description:
            'Hospital biomedical engineering software for medical equipment inventory, preventive maintenance, breakdowns, calibration compliance, contracts, and QR tracking.',
          theme_color: '#0f766e',
          background_color: '#f8fafc',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          categories: ['medical', 'productivity', 'utilities'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          navigateFallbackDenylist: [/^\/api\//],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    build: {
      chunkSizeWarningLimit: 900,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-firebase',
                test: /node_modules[\\/](?:firebase|@firebase)/,
              },
              {
                name: 'vendor-pdf',
                test: /node_modules[\\/](?:jspdf|jspdf-autotable|html2canvas|fflate)/,
              },
              {
                name: 'vendor-excel',
                test: /node_modules[\\/]xlsx/,
              },
              {
                name: 'vendor-charts',
                test: /node_modules[\\/](?:recharts|d3-)/,
              },
              {
                name: 'vendor-react',
                test: /node_modules[\\/](?:react|react-dom|lucide-react|qrcode\.react)/,
              },
            ],
          },
        },
      },
    },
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
    },
  };
});
