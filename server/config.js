import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function configuration() {
  const env = process.env;
  const dev = process.argv.includes('--dev');
  const hotspot = process.argv.includes('--hotspot');
  const demo = hotspot || env.DEMO_MODE === 'true' || (dev && env.DEMO_MODE !== 'false' && !env.DATABASE_URL);
  const port = Number(env.PORT || 5173);
  const host = hotspot ? '192.168.137.1' : (env.HOST || '127.0.0.1');
  const origin = new URL(hotspot ? `http://${host}:${port}` : (env.PUBLIC_ORIGIN || `http://localhost:${port}`));
  const data = resolve(env.DATA_DIR || '.data');
  const secure = origin.protocol === 'https:';
  const localDemo = host === '127.0.0.1' && ['localhost', '127.0.0.1'].includes(origin.hostname);
  const hotspotDemo = hotspot && !dev && host === '192.168.137.1'
    && origin.origin === `http://${host}:${port}`;
  if (demo && (env.DATABASE_URL || !(localDemo || hotspotDemo))) {
    throw new Error('Demo mode requires embedded storage and a loopback or explicitly enabled Windows hotspot address.');
  }
  if (!demo && !dev && (!env.DATABASE_URL || !secure)) {
    throw new Error('A deployed instance requires PostgreSQL and an HTTPS PUBLIC_ORIGIN.');
  }

  let key = env.TICKET_SIGNING_KEY;
  if (demo && !key) {
    await mkdir(data, { recursive: true });
    const file = resolve(data, 'demo-signing-key');
    try {
      await writeFile(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    key = (await readFile(file, 'utf8')).trim();
  }
  if (!key || Buffer.byteLength(key) < 32) throw new Error('Set TICKET_SIGNING_KEY to a random secret of at least 32 bytes.');
  if (!demo && !(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)) throw new Error('Set the Google OAuth client ID and secret.');

  return {
    dev, demo, key, port, host, origin: origin.origin, secure,
    googleId: env.GOOGLE_CLIENT_ID, googleSecret: env.GOOGLE_CLIENT_SECRET,
    url: env.DATABASE_URL, directory: resolve(data, demo ? 'demo-pg' : 'postgres'),
  };
}
