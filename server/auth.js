import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { one } from './database.js';
import { demoUsers } from './demo.js';
import { assert, seal, unseal } from './http.js';

const sessionAge = 12 * 60 * 60 * 1000;
const hash = token => createHash('sha256').update(token).digest('hex');
const localPath = value => typeof value === 'string' && /^\/(?![\\/])[^\\\r\n]*$/.test(value) ? value : '/';

export function addAuth(api, db, config) {
  const sessionCookie = config.secure ? '__Host-ticketlii' : 'ticketlii_session';
  const options = { httpOnly: true, secure: config.secure, sameSite: 'lax', path: '/' };
  const googleEnabled = !config.demo;
  const callback = config.origin + '/api/auth/google/callback';
  const google = new OAuth2Client(config.googleId, config.googleSecret, callback);

  async function startSession(req, res, user) {
    await endSession(req);
    const token = randomBytes(32).toString('base64url');
    await db.query('INSERT INTO sessions VALUES ($1,$2,$3)', [hash(token), user.id, new Date(Date.now() + sessionAge).toISOString()]);
    res.cookie(sessionCookie, token, { ...options, maxAge: sessionAge });
  }

  async function endSession(req) {
    if (typeof req.cookies[sessionCookie] === 'string') {
      await db.query('DELETE FROM sessions WHERE token_hash=$1', [hash(req.cookies[sessionCookie])]);
    }
  }

  api.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const matchingOrigin = req.get('origin') === config.origin;
      const demoOrigin = config.demo && req.get('origin') === 'http://127.0.0.1:' + config.port;
      assert(matchingOrigin || demoOrigin, 403, 'This request must originate from Ticketlii.');
    }
    const token = req.cookies[sessionCookie];
    if (typeof token === 'string') {
      req.user = await one(db, `SELECT u.id, u.name, u.email, u.role FROM users u
        JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=$1 AND s.expires_at>now()`, [hash(token)]);
    }
    next();
  });

  api.get('/session', (req, res) => res.json({ user: req.user || null, demo: config.demo, googleEnabled }));
  api.post('/auth/logout', async (req, res) => {
    await endSession(req);
    res.clearCookie(sessionCookie, options).sendStatus(204);
  });

  if (config.demo) {
    api.post('/auth/demo', async (req, res) => {
      assert(demoUsers.some(([role]) => req.body.role === role), 400, 'Choose a demo account.');
      const user = await one(db, 'SELECT id, name, email, role FROM users WHERE google_id=$1', ['demo-' + req.body.role]);
      await startSession(req, res, user);
      res.json(user);
    });
    return;
  }

  api.get('/auth/google', (req, res) => {
    const state = randomBytes(32).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    const flow = { state, nonce, after: localPath(req.query.next), expires: Date.now() + 600000 };
    res.cookie('ticketlii_oauth', seal(config.key, 'oauth', flow), { ...options, maxAge: 600000 });
    res.redirect(google.generateAuthUrl({ scope: ['openid', 'email', 'profile'], state, nonce }));
  });

  api.get('/auth/google/callback', async (req, res) => {
    const flow = unseal(config.key, 'oauth', req.cookies.ticketlii_oauth);
    res.clearCookie('ticketlii_oauth', options);
    const errorUrl = '/sign-in?' + new URLSearchParams({ error: 'google', next: localPath(flow?.after) });
    if (!flow || flow.expires < Date.now() || flow.state !== req.query.state || typeof req.query.code !== 'string') {
      return res.redirect(errorUrl);
    }
    let identity;
    try {
      const { tokens } = await google.getToken(req.query.code);
      const verified = await google.verifyIdToken({ idToken: tokens.id_token, audience: config.googleId });
      identity = verified.getPayload();
      if (!identity?.email_verified || !identity.email || identity.nonce !== flow.nonce) return res.redirect(errorUrl);
    } catch {
      return res.redirect(errorUrl);
    }
    const user = await one(db, `INSERT INTO users(id, google_id, name, email) VALUES ($1,$2,$3,$4)
      ON CONFLICT (google_id) DO UPDATE SET name=excluded.name, email=excluded.email RETURNING id`,
    [randomUUID(), identity.sub, identity.name || identity.email, identity.email.toLowerCase()]);
    await startSession(req, res, user);
    res.redirect(flow.after);
  });
}
