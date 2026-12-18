import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { migrate, openDatabase } from '../server/database.js';
import { seedDemo } from '../server/demo.js';

export const sampleReceipt = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAI0lEQVR4nGP8//8/AymAiSTVDKMaiANMRKqDg1ENxACSQwkAVW0DHeN02ZEAAAAASUVORK5CYII=',
  'base64',
);

async function freePort() {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise(close => listener.close(close));
  return port;
}

export async function localServer(t, { prepare, google = false } = {}) {
  const temp = resolve(tmpdir());
  const directory = await mkdtemp(join(temp, 'ticketlii-test-'));
  let server;
  let exited;
  t.after(async () => {
    server?.kill();
    await exited;
    if (dirname(directory) === temp && basename(directory).startsWith('ticketlii-test-')) {
      await rm(directory, { recursive: true, force: true, maxRetries: 2 });
    }
  });
  if (prepare) {
    const db = await openDatabase({ directory: join(directory, 'demo-pg') });
    try {
      await migrate(db);
      await seedDemo(db);
      await prepare(db);
    } finally { await db.close(); }
  }
  const port = await freePort();
  const origin = 'http://127.0.0.1:' + port;
  const settings = google ? {
    DEMO_MODE: 'false', GOOGLE_CLIENT_ID: 'qa-fixture.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'qa-fixture', TICKET_SIGNING_KEY: randomBytes(32).toString('hex'),
  } : { DEMO_MODE: 'true', TICKET_SIGNING_KEY: '' };
  server = spawn(process.execPath, google ? ['server/index.js', '--dev'] : ['server/index.js'], {
    env: { ...process.env, ...settings, DATABASE_URL: '', DATA_DIR: directory, PORT: String(port),
      HOST: '127.0.0.1', PUBLIC_ORIGIN: origin },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  exited = once(server, 'exit');
  let stderr = '';
  server.stderr.on('data', chunk => { stderr += chunk; });
  const lines = createInterface({ input: server.stdout });
  const ready = new Promise(resolveReady => {
    lines.on('line', line => {
      if (line.startsWith('Ticketlii ') && line.endsWith(origin)) resolveReady();
    });
  });
  await Promise.race([
    ready,
    exited.then(code => { throw new Error('Server exited: ' + code + '\n' + stderr); }),
  ]);
  async function request(path, { cookie, method = 'GET', body, redirect = 'follow' } = {}) {
    const headers = { Origin: origin };
    if (cookie) headers.Cookie = cookie;
    if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
    return fetch(origin + '/api' + path, { method, headers, redirect, body: body instanceof FormData ? body : JSON.stringify(body) });
  }
  async function login(role) {
    const response = await request('/auth/demo', { method: 'POST', body: { role } });
    assert.equal(response.status, 200, stderr);
    return { cookie: response.headers.get('set-cookie').split(';')[0], user: await response.json() };
  }
  return { origin, directory, request, login, logs: () => stderr };
}
