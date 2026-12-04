import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';

import {
  createStandaloneDesktopPackageZip,
  STANDALONE_PACKAGE_FILENAME,
} from './server/standalonePackage.ts';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const ROOT_DIR = import.meta.dirname;
const DIST_DIR = path.resolve(ROOT_DIR, 'dist');
const INDEX_HTML_PATH = path.join(DIST_DIR, 'index.html');
const IS_DEV = process.env.BIOTRACK_DEV_MIDDLEWARE === 'true';
const LOCAL_DISK_DB_ENABLED = process.env.BIOTRACK_LOCAL_DB === 'true';
const DATA_DIR = process.env.BIOTRACK_DATA_DIR
  ? path.resolve(process.env.BIOTRACK_DATA_DIR)
  : path.join(ROOT_DIR, 'biotrack-data');
const WORKSTATION_DB_PATH = path.join(DATA_DIR, 'biotrack-database.json');

export function buildHealthPayload(
  mode: 'development' | 'production',
  options?: { localDiskDb?: boolean; desktopPackage?: boolean },
) {
  return {
    status: 'ok',
    app: 'BioTrack',
    version: '1.0.0',
    mode,
    capabilities: {
      localDiskDb: options?.localDiskDb ?? LOCAL_DISK_DB_ENABLED,
      desktopPackage: options?.desktopPackage ?? fs.existsSync(INDEX_HTML_PATH),
    },
    timestamp: new Date().toISOString(),
  };
}

function readLocalDiskWorkspace(): Record<string, unknown> | null {
  if (!fs.existsSync(WORKSTATION_DB_PATH)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(WORKSTATION_DB_PATH, 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function writeLocalDiskWorkspace(payload: Record<string, unknown>): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = path.join(DATA_DIR, `.biotrack-tmp-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(tmpPath, WORKSTATION_DB_PATH);
}

export async function createBioTrackServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '25mb' }));

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json(buildHealthPayload(IS_DEV ? 'development' : 'production'));
  });

  app.get('/api/download/desktop-package', (_req: Request, res: Response) => {
    try {
      const zipBytes = createStandaloneDesktopPackageZip(DIST_DIR);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${STANDALONE_PACKAGE_FILENAME}"`,
      );
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Content-Length', String(zipBytes.byteLength));
      res.status(200).send(Buffer.from(zipBytes));
    } catch (err) {
      res.status(503).json({
        error:
          err instanceof Error
            ? err.message
            : 'Standalone desktop package is unavailable until the production build completes.',
      });
    }
  });

  if (LOCAL_DISK_DB_ENABLED) {
    app.get('/api/workstation-db', (_req: Request, res: Response) => {
      const workspace = readLocalDiskWorkspace();
      res.status(200).json({
        exists: Boolean(workspace),
        dbPath: WORKSTATION_DB_PATH,
        workspace,
      });
    });

    app.put('/api/workstation-db', (req: Request, res: Response) => {
      const body = req.body as Record<string, unknown> | null;
      if (!body || typeof body !== 'object' || !Array.isArray(body.assets)) {
        res.status(400).json({ error: 'Invalid workstation database payload.' });
        return;
      }
      writeLocalDiskWorkspace({
        ...body,
        updatedAt: new Date().toISOString(),
      });
      res.status(200).json({ ok: true, dbPath: WORKSTATION_DB_PATH });
    });
  }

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
