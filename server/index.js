import { readFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { resolve } from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { configuration } from './config.js';
import { migrate, openDatabase } from './database.js';
import { seedDemo } from './demo.js';
import { addAuth } from './auth.js';
import { addEvents } from './events.js';
import { addBookings } from './bookings.js';
import { addStaff } from './staff.js';

const config = await configuration();
const db = await openDatabase(config);
await migrate(db);
if (config.demo) await seedDemo(db);

const app = express();
const server = createHttpServer(app);
const api = express.Router();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(self)',
  });
  if (config.secure) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});
api.use(express.json({ limit: '20kb' }), cookieParser());
addAuth(api, db, config);
addEvents(api, db);
addBookings(api, db, config);
addStaff(api, db, config);
api.use((_req, res) => res.status(404).json({ error: 'This resource could not be found.' }));
app.use('/api', api);

if (config.dev) {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true, ws: { server } }, appType: 'custom' });
  app.use(vite.middlewares);
  app.get(/.*/, async (req, res) => {
    res.type('html').send(await vite.transformIndexHtml(req.originalUrl, await readFile('index.html', 'utf8')));
  });
} else {
  app.use((_req, res, next) => {
    res.set('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    next();
  });
  app.use(express.static(resolve('dist')));
  app.get(/.*/, (_req, res) => res.sendFile(resolve('dist/index.html')));
}

app.use((error, _req, res, _next) => {
  if (error.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'The file must be 5 MB or smaller.' });
  if (error.name === 'MulterError') return res.status(400).json({ error: 'Upload one file in the expected field.' });
  if (error.status >= 400 && error.status < 500) return res.status(error.status).json({ error: error.message });
  console.error(error.code || error.name, error.constraint || '');
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

server.listen(config.port, config.host, () => {
  console.log(`Ticketlii ${config.demo ? 'demo' : 'app'} ready at ${config.origin}`);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(async () => {
    await db.close();
    process.exit(0);
  }));
}
