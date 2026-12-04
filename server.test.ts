import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildHealthPayload, createBioTrackServer } from './server.ts';
import {
  buildStandaloneServerScript,
  createStandaloneDesktopPackageZip,
} from './server/standalonePackage.ts';

function parseZipEntries(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = bytes.length - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50, 'Missing ZIP EOCD signature');
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  let cdCursor = view.getUint32(eocdOffset + 16, true);

  const decoder = new TextDecoder();
  const result = new Map<string, Uint8Array>();

  for (let i = 0; i < totalEntries; i += 1) {
    assert.equal(view.getUint32(cdCursor, true), 0x02014b50, 'Invalid central directory header');
    const compSize = view.getUint32(cdCursor + 20, true);
    const nameLen = view.getUint16(cdCursor + 28, true);
    const extraLen = view.getUint16(cdCursor + 30, true);
    const commentLen = view.getUint16(cdCursor + 32, true);
    const localOffset = view.getUint32(cdCursor + 42, true);
    const name = decoder.decode(bytes.subarray(cdCursor + 46, cdCursor + 46 + nameLen));

    assert.equal(view.getUint32(localOffset, true), 0x04034b50, `Invalid local header for ${name}`);
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    result.set(name, bytes.subarray(dataStart, dataStart + compSize));

    cdCursor += 46 + nameLen + extraLen + commentLen;
  }

  return result;
}

test('buildHealthPayload returns structured BioTrack readiness payload with capabilities', () => {
  const payload = buildHealthPayload('production', {
    localDiskDb: true,
    desktopPackage: true,
  });
  assert.equal(payload.status, 'ok');
  assert.equal(payload.app, 'BioTrack');
  assert.equal(payload.version, '1.0.0');
  assert.equal(payload.mode, 'production');
  assert.deepEqual(payload.capabilities, {
    localDiskDb: true,
    desktopPackage: true,
  });
  assert.ok(!Number.isNaN(Date.parse(payload.timestamp)));
});

test('createBioTrackServer serves built SPA, PWA manifest, /api/health, and /api/download/desktop-package', async () => {
  const distDir = path.resolve(import.meta.dirname, 'dist');
  const indexHtmlPath = path.join(distDir, 'index.html');
  assert.equal(
    fs.existsSync(indexHtmlPath),
    true,
    'dist/index.html must exist before running production server integration test',
  );

  const app = await createBioTrackServer();
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected ephemeral TCP server address');
    }
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    const healthJson = (await healthRes.json()) as {
      status: string;
      app: string;
      capabilities: { desktopPackage: boolean; localDiskDb: boolean };
    };
    assert.equal(healthJson.status, 'ok');
    assert.equal(healthJson.app, 'BioTrack');
    assert.equal(healthJson.capabilities.desktopPackage, true);

    const zipRes = await fetch(`${baseUrl}/api/download/desktop-package`);
    assert.equal(zipRes.status, 200);
    assert.match(zipRes.headers.get('content-type') ?? '', /application\/zip/);
    assert.match(
      zipRes.headers.get('content-disposition') ?? '',
      /BioTrack-Desktop-Standalone\.zip/,
    );
    const zipBytes = new Uint8Array(await zipRes.arrayBuffer());
    assert.equal(zipBytes[0], 0x50);
    assert.equal(zipBytes[1], 0x4b);

    const entries = parseZipEntries(zipBytes);
    assert.ok(entries.has('BioTrack-Standalone/biotrack-desktop.mjs'));
    assert.ok(entries.has('BioTrack-Standalone/Start-BioTrack.bat'));
    assert.ok(entries.has('BioTrack-Standalone/Start-BioTrack.command'));
    assert.ok(entries.has('BioTrack-Standalone/start-biotrack.sh'));
    assert.ok(entries.has('BioTrack-Standalone/README.txt'));
    assert.ok(entries.has('BioTrack-Standalone/app/index.html'));

    const rootRes = await fetch(`${baseUrl}/?asset=BIO-1001`);
    assert.equal(rootRes.status, 200);
    assert.match(rootRes.headers.get('cache-control') ?? '', /no-cache/);
    const html = await rootRes.text();
    assert.match(html, /BioTrack/);

    const manifestRes = await fetch(`${baseUrl}/manifest.webmanifest`);
    assert.equal(manifestRes.status, 200);
    const manifestJson = (await manifestRes.json()) as { short_name: string };
    assert.equal(manifestJson.short_name, 'BioTrack');

    const spaFallbackRes = await fetch(`${baseUrl}/equipment/BIO-1001`);
    assert.equal(spaFallbackRes.status, 200);
    assert.match(await spaFallbackRes.text(), /<div id="root">/);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test('extracted standalone desktop software serves UI and persists database to local disk', async () => {
  const distDir = path.resolve(import.meta.dirname, 'dist');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'biotrack-standalone-test-'));
  const pkgRoot = path.join(tmpRoot, 'BioTrack-Standalone');
  const appDir = path.join(pkgRoot, 'app');
  const dataDir = path.join(pkgRoot, 'biotrack-data');

  let child: import('node:child_process').ChildProcess | null = null;

  try {
    // Package and extract into isolated temp folder
    const zipBytes = createStandaloneDesktopPackageZip(distDir);
    const entries = parseZipEntries(zipBytes);
    for (const [entryPath, content] of entries.entries()) {
      const targetPath = path.join(tmpRoot, entryPath);
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, content);
    }
    assert.ok(fs.existsSync(path.join(appDir, 'index.html')));

    // Sanity check script matches generator
    assert.equal(
      fs.readFileSync(path.join(pkgRoot, 'biotrack-desktop.mjs'), 'utf8'),
      buildStandaloneServerScript(),
    );

    const serverUrl = await new Promise<string>((resolve, reject) => {
      const proc = spawn(
        process.execPath,
        [path.join(pkgRoot, 'biotrack-desktop.mjs'), '--no-browser'],
        {
          cwd: pkgRoot,
          env: {
            ...process.env,
            PORT: '0',
            HOST: '127.0.0.1',
            BIOTRACK_DATA_DIR: dataDir,
            BIOTRACK_NO_BROWSER: 'true',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      child = proc;

      let stdoutBuf = '';
      let stderrBuf = '';
      const timeout = setTimeout(() => {
        reject(new Error(`Standalone server start timed out. stdout=${stdoutBuf} stderr=${stderrBuf}`));
      }, 10000);

      proc.stdout?.on('data', (chunk) => {
        stdoutBuf += chunk.toString('utf8');
        const match = stdoutBuf.match(/Application URL\s*:\s*(http:\/\/127\.0\.0\.1:\d+)/);
        if (match) {
          clearTimeout(timeout);
          resolve(match[1]);
        }
      });

      proc.stderr?.on('data', (chunk) => {
        stderrBuf += chunk.toString('utf8');
      });

      proc.on('exit', (code) => {
        clearTimeout(timeout);
        if (code !== 0 && code !== null) {
          reject(new Error(`Standalone server exited with code ${code}: ${stderrBuf}`));
        }
      });
    });

    const healthRes = await fetch(`${serverUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as {
      mode: string;
      capabilities: { localDiskDb: boolean; desktopPackage: boolean };
    };
    assert.equal(health.mode, 'standalone-desktop');
    assert.equal(health.capabilities.localDiskDb, true);

    const homeRes = await fetch(`${serverUrl}/`);
    assert.equal(homeRes.status, 200);
    assert.match(await homeRes.text(), /BioTrack/);

    // Invalid payload must return 400
    const badPut = await fetch(`${serverUrl}/api/workstation-db`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invalid: true }),
    });
    assert.equal(badPut.status, 400);

    // Valid snapshot persists to biotrack-database.json
    const sampleSnapshot = {
      assets: [
        {
          id: 'asset-standalone-1',
          assetCode: 'BIO-1001',
          name: 'Standalone Infusion Pump',
          category: 'Infusion',
          manufacturer: 'B. Braun',
          model: 'Infusomat Space',
          serialNumber: 'SN-STAND-01',
          department: 'ICU',
          location: 'ICU Bay 02',
          assignedEngineer: 'Rohan Nair',
          purchaseDate: '2026-01-10',
          purchaseCost: 4500,
          warrantyEnd: '2029-01-10',
          status: 'Operational',
          riskClass: 'High',
          lastPmDate: '2026-06-01',
          nextPmDate: '2026-12-01',
          nextCalibrationDate: '2027-01-10',
        },
      ],
      pms: [],
      breakdowns: [],
      calibrations: [],
      contracts: [],
      partOrders: [],
      manufacturerCalls: [],
      activityLogs: [],
      users: [
        {
          id: 'admin-local',
          name: 'Biomedical Administrator',
          email: 'admin@hospital.local',
          role: 'Administrator',
          department: 'Biomedical Engineering',
          specialty: 'Lead',
          active: true,
        },
      ],
      currentUserId: 'admin-local',
      hospitalName: 'BioTrack General Hospital',
    };

    const saveRes = await fetch(`${serverUrl}/api/workstation-db`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sampleSnapshot),
    });
    assert.equal(saveRes.status, 200);
    const dbFilePath = path.join(dataDir, 'biotrack-database.json');
    assert.equal(fs.existsSync(dbFilePath), true);

    const readRes = await fetch(`${serverUrl}/api/workstation-db`);
    assert.equal(readRes.status, 200);
    const readJson = (await readRes.json()) as {
      exists: boolean;
      workspace: { assets: Array<{ assetCode: string }>; hospitalName: string };
    };
    assert.equal(readJson.exists, true);
    assert.equal(readJson.workspace.assets[0].assetCode, 'BIO-1001');
    assert.equal(readJson.workspace.hospitalName, 'BioTrack General Hospital');
  } finally {
    if (child && !(child as import('node:child_process').ChildProcess).killed) {
      (child as import('node:child_process').ChildProcess).kill('SIGTERM');
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

