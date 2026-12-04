import fs from 'node:fs';
import path from 'node:path';
import { buildZipArchive, type ZipEntryInput } from '../src/utils/zipBuilder.ts';

export const STANDALONE_PACKAGE_FILENAME = 'BioTrack-Desktop-Standalone.zip';

export function buildStandaloneServerScript(): string {
  return `#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_DIR = path.join(__dirname, 'app');
const DATA_DIR = process.env.BIOTRACK_DATA_DIR
  ? path.resolve(process.env.BIOTRACK_DATA_DIR)
  : path.join(__dirname, 'biotrack-data');
const DB_PATH = path.join(DATA_DIR, 'biotrack-database.json');
const BACKUP_DB_PATH = path.join(DATA_DIR, 'biotrack-database.bak.json');
const HOST = process.env.HOST || '127.0.0.1';
const BASE_PORT = Number(process.env.PORT ?? 3470);
const NO_BROWSER = process.env.BIOTRACK_NO_BROWSER === 'true' || process.argv.includes('--no-browser');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readWorkstationDb() {
  ensureDataDir();
  if (!fs.existsSync(DB_PATH)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeWorkstationDb(payload) {
  ensureDataDir();
  const serialized = JSON.stringify(payload, null, 2);
  if (fs.existsSync(DB_PATH)) {
    try {
      fs.copyFileSync(DB_PATH, BACKUP_DB_PATH);
    } catch {
      // Non-fatal backup write failure
    }
  }
  const tmpPath = path.join(DATA_DIR, \`.biotrack-tmp-\${process.pid}-\${Date.now()}.json\`);
  fs.writeFileSync(tmpPath, serialized, 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readRequestBody(req, limitBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(new Error('Payload exceeds maximum size limit'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function resolveStaticPath(urlPath) {
  let decoded = '/';
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return path.join(APP_DIR, 'index.html');
  }
  const safePath = path.normalize(decoded).replace(/^(\\.\\.(\\/|\\\\|$))+/, '');
  const trimmed = safePath.replace(/^[/\\\\]+/, '');
  const candidate = path.join(APP_DIR, trimmed || 'index.html');
  if (candidate !== APP_DIR && !candidate.startsWith(APP_DIR + path.sep)) {
    return path.join(APP_DIR, 'index.html');
  }
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }
  return path.join(APP_DIR, 'index.html');
}

export function createStandaloneHttpServer() {
  return http.createServer(async (req, res) => {
    const method = req.method || 'GET';
    const urlPath = (req.url || '/').split('?')[0];

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    if (urlPath === '/api/health' && method === 'GET') {
      sendJson(res, 200, {
        status: 'ok',
        app: 'BioTrack',
        version: '1.0.0',
        mode: 'standalone-desktop',
        capabilities: {
          localDiskDb: true,
          desktopPackage: false,
        },
        dataDirectory: DATA_DIR,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    if (urlPath === '/api/workstation-db') {
      if (method === 'GET') {
        const record = readWorkstationDb();
        sendJson(res, 200, {
          exists: Boolean(record),
          dbPath: DB_PATH,
          workspace: record,
        });
        return;
      }
      if (method === 'PUT') {
        try {
          const raw = await readRequestBody(req);
          const parsed = JSON.parse(raw);
          if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.assets)) {
            sendJson(res, 400, { error: 'Invalid BioTrack workstation state payload.' });
            return;
          }
          writeWorkstationDb({
            ...parsed,
            updatedAt: new Date().toISOString(),
          });
          sendJson(res, 200, { ok: true, dbPath: DB_PATH });
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : 'Unable to save database.' });
        }
        return;
      }
    }

    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }

    const filePath = resolveStaticPath(urlPath);
    const ext = path.extname(filePath).toLowerCase();
    const base = path.basename(filePath);
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const noCache =
      base === 'sw.js' ||
      base.startsWith('workbox-') ||
      base === 'manifest.webmanifest' ||
      ext === '.html';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': noCache
        ? 'no-cache, no-store, must-revalidate'
        : 'public, max-age=31536000, immutable',
    });

    if (method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });
}

function launchDesktopWindow(appUrl) {
  if (NO_BROWSER) return;
  const platform = process.platform;

  if (platform === 'win32') {
    const candidates = [
      'C:\\\\Program Files (x86)\\\\Microsoft\\\\Edge\\\\Application\\\\msedge.exe',
      'C:\\\\Program Files\\\\Microsoft\\\\Edge\\\\Application\\\\msedge.exe',
      'C:\\\\Program Files\\\\Google\\\\Chrome\\\\Application\\\\chrome.exe',
      'C:\\\\Program Files (x86)\\\\Google\\\\Chrome\\\\Application\\\\chrome.exe',
    ];
    const browser = candidates.find((p) => fs.existsSync(p));
    if (browser) {
      const child = spawn(browser, [\`--app=\${appUrl}\`, '--new-window'], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      return;
    }
    execFile('cmd', ['/c', 'start', '', appUrl], { windowsHide: true }, () => {});
    return;
  }

  if (platform === 'darwin') {
    const chromeApp = '/Applications/Google Chrome.app';
    const edgeApp = '/Applications/Microsoft Edge.app';
    if (fs.existsSync(chromeApp)) {
      const child = spawn('open', ['-na', chromeApp, '--args', \`--app=\${appUrl}\`], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      return;
    }
    if (fs.existsSync(edgeApp)) {
      const child = spawn('open', ['-na', edgeApp, '--args', \`--app=\${appUrl}\`], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      return;
    }
    execFile('open', [appUrl], () => {});
    return;
  }

  const linuxBrowsers = ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge'];
  for (const bin of linuxBrowsers) {
    try {
      const child = spawn(bin, [\`--app=\${appUrl}\`], {
        detached: true,
        stdio: 'ignore',
      });
      child.on('error', () => {});
      child.unref();
      return;
    } catch {
      // Try next browser binary
    }
  }
  execFile('xdg-open', [appUrl], () => {});
}

function listenWithPortFallback(server, port, attemptsLeft = 20) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      if (err && err.code === 'EADDRINUSE' && port !== 0 && attemptsLeft > 0) {
        server.off('error', onError);
        resolve(listenWithPortFallback(server, port + 1, attemptsLeft - 1));
        return;
      }
      reject(err);
    };
    server.once('error', onError);
    server.listen(port, HOST, () => {
      server.off('error', onError);
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve(actualPort);
    });
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  if (!fs.existsSync(path.join(APP_DIR, 'index.html'))) {
    console.error('Error: app/index.html missing. Keep biotrack-desktop.mjs next to the app/ folder.');
    process.exit(1);
  }
  ensureDataDir();
  const server = createStandaloneHttpServer();
  listenWithPortFallback(server, Number.isFinite(BASE_PORT) ? BASE_PORT : 3470)
    .then((actualPort) => {
      const appUrl = \`http://\${HOST}:\${actualPort}\`;
      console.log('====================================================');
      console.log(' BioTrack Clinical CMMS - Standalone Workstation');
      console.log(\` Application URL : \${appUrl}\`);
      console.log(\` Local Database  : \${DB_PATH}\`);
      console.log(' Press Ctrl+C in this window to stop BioTrack.');
      console.log('====================================================');
      launchDesktopWindow(appUrl);
    })
    .catch((err) => {
      console.error('Failed to start BioTrack standalone workstation:', err);
      process.exit(1);
    });
}
`;
}

export function buildWindowsLauncherBat(): string {
  return [
    '@echo off',
    'title BioTrack Biomedical CMMS - Standalone Workstation',
    'cd /d "%~dp0"',
    'where node >nul 2>nul',
    'if %errorlevel% neq 0 (',
    '  echo.',
    '  echo [BioTrack] Node.js 18+ is required to run the standalone workstation server.',
    '  echo Download the LTS installer from https://nodejs.org/ and re-run Start-BioTrack.bat.',
    '  echo.',
    '  pause',
    '  exit /b 1',
    ')',
    'node "%~dp0biotrack-desktop.mjs"',
    'if %errorlevel% neq 0 pause',
    '',
  ].join('\r\n');
}

export function buildMacLauncherCommand(): string {
  return [
    '#!/usr/bin/env bash',
    'set -e',
    'cd "$(dirname "$0")"',
    'if ! command -v node >/dev/null 2>&1; then',
    '  echo "[BioTrack] Node.js 18+ is required. Install from https://nodejs.org/ or brew install node."',
    '  read -r -p "Press Enter to exit..."',
    '  exit 1',
    'fi',
    'node "./biotrack-desktop.mjs"',
    '',
  ].join('\n');
}

export function buildLinuxLauncherSh(): string {
  return [
    '#!/usr/bin/env bash',
    'set -e',
    'cd "$(dirname "$0")"',
    'if ! command -v node >/dev/null 2>&1; then',
    '  echo "[BioTrack] Node.js 18+ is required. Install via your package manager or https://nodejs.org/."',
    '  exit 1',
    'fi',
    'node "./biotrack-desktop.mjs"',
    '',
  ].join('\n');
}

export function buildStandaloneReadme(): string {
  return [
    'BioTrack — Standalone Biomedical Equipment Asset Management Software (v1.0.0)',
    '===============================================================================',
    '',
    'This portable package runs BioTrack completely standalone on your hospital workstation',
    'with a local hard-drive database (./biotrack-data/biotrack-database.json) and offline',
    'Service Worker caching. Zero internet connection or cloud account is required.',
    '',
    'REQUIREMENTS',
    '------------',
    '- Node.js 18+ installed (https://nodejs.org/)',
    '- Google Chrome, Microsoft Edge, or any modern desktop browser',
    '',
    'HOW TO LAUNCH',
    '-------------',
    '- Windows: Double-click Start-BioTrack.bat',
    '- macOS  : Double-click Start-BioTrack.command (or run: chmod +x Start-BioTrack.command && ./Start-BioTrack.command)',
    '- Linux  : Run ./start-biotrack.sh (or: node biotrack-desktop.mjs)',
    '',
    'WHERE YOUR DATA IS SAVED',
    '------------------------',
    'All hospital assets, preventive maintenance logs, breakdown tickets, calibration',
    'certificates, contracts, spare part orders, and audit trails are automatically stored in:',
    '  ./biotrack-data/biotrack-database.json (with rolling .bak backup)',
    '',
    'You can also restore a previous BioTrack JSON backup anytime from Audit & Backup,',
    'or optionally sign in with Google to synchronize with Cloud Firestore.',
    '',
  ].join('\n');
}

function collectFilesRecursive(dir: string, prefix = ''): ZipEntryInput[] {
  const entries: ZipEntryInput[] = [];
  const items = fs.readdirSync(dir, { withFileTypes: true });
  items.sort((a, b) => a.name.localeCompare(b.name));

  for (const item of items) {
    const absPath = path.join(dir, item.name);
    const relPath = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.isDirectory()) {
      entries.push(...collectFilesRecursive(absPath, relPath));
    } else if (item.isFile()) {
      entries.push({
        name: `BioTrack-Standalone/app/${relPath}`,
        data: fs.readFileSync(absPath),
      });
    }
  }
  return entries;
}

export function createStandaloneDesktopPackageZip(distDir: string): Uint8Array {
  const indexPath = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    throw new Error(
      `Production bundle not found at ${indexPath}. Run "npm run build" before packaging standalone software.`,
    );
  }

  const entries: ZipEntryInput[] = [
    {
      name: 'BioTrack-Standalone/biotrack-desktop.mjs',
      data: buildStandaloneServerScript(),
      executable: true,
    },
    {
      name: 'BioTrack-Standalone/Start-BioTrack.bat',
      data: buildWindowsLauncherBat(),
    },
    {
      name: 'BioTrack-Standalone/Start-BioTrack.command',
      data: buildMacLauncherCommand(),
      executable: true,
    },
    {
      name: 'BioTrack-Standalone/start-biotrack.sh',
      data: buildLinuxLauncherSh(),
      executable: true,
    },
    {
      name: 'BioTrack-Standalone/README.txt',
      data: buildStandaloneReadme(),
    },
    ...collectFilesRecursive(distDir),
  ];

  return buildZipArchive(entries);
}
