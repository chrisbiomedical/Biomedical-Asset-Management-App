import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { buildHealthPayload, createBioTrackServer } from './server.ts';

test('buildHealthPayload returns structured BioTrack readiness payload', () => {
  const payload = buildHealthPayload('production');
  assert.equal(payload.status, 'ok');
  assert.equal(payload.app, 'BioTrack');
  assert.equal(payload.version, '1.0.0');
  assert.equal(payload.mode, 'production');
  assert.ok(!Number.isNaN(Date.parse(payload.timestamp)));
});

test('createBioTrackServer serves built SPA, PWA manifest, security headers, and /api/health', async () => {
  const indexHtmlPath = path.resolve(import.meta.dirname, 'dist', 'index.html');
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
    const healthJson = (await healthRes.json()) as { status: string; app: string };
    assert.equal(healthJson.status, 'ok');
    assert.equal(healthJson.app, 'BioTrack');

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
