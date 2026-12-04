import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const ROOT_DIR = import.meta.dirname;
const DIST_DIR = path.resolve(ROOT_DIR, 'dist');
const INDEX_HTML_PATH = path.join(DIST_DIR, 'index.html');
const IS_DEV = process.env.BIOTRACK_DEV_MIDDLEWARE === 'true';

export function buildHealthPayload(mode: 'development' | 'production') {
  return {
    status: 'ok',
    app: 'BioTrack',
    version: '1.0.0',
    mode,
    timestamp: new Date().toISOString(),
  };
}

export async function createBioTrackServer() {
  const app = express();
  app.disable('x-powered-by');

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json(buildHealthPayload(IS_DEV ? 'development' : 'production'));
  });

  if (IS_DEV) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
    return app;
  }

  if (!fs.existsSync(INDEX_HTML_PATH)) {
    throw new Error(
      `Production bundle not found at ${INDEX_HTML_PATH}. Run "npm run build" before starting the server.`,
    );
  }

  app.use(
    '/assets',
    express.static(path.join(DIST_DIR, 'assets'), {
      maxAge: '1y',
      immutable: true,
    }),
  );

  app.use(
    express.static(DIST_DIR, {
      index: false,
      setHeaders: (res, filePath) => {
        const base = path.basename(filePath);
        if (
          base === 'sw.js' ||
          base.startsWith('workbox-') ||
          base === 'manifest.webmanifest' ||
          base.endsWith('.html')
        ) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        }
      },
    }),
  );

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(INDEX_HTML_PATH);
  });

  return app;
}

const isMainEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);

if (isMainEntry) {
  createBioTrackServer()
    .then((app) => {
      app.listen(PORT, HOST, () => {
        console.log(
          `BioTrack CMMS server listening on http://${HOST}:${PORT} (${IS_DEV ? 'development' : 'production'})`,
        );
      });
    })
    .catch((err) => {
      console.error('Failed to start BioTrack server:', err);
      process.exit(1);
    });
}
