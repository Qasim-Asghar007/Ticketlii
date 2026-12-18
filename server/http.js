import { createHmac, timingSafeEqual } from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import multer from 'multer';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function assert(condition, status, message) {
  if (!condition) throw new HttpError(status, message);
}

export const denied = 'You do not have access to this resource.';
export function requireRole(role) {
  return (req, res, next) => {
    assert(req.user, 401, 'Sign in to continue.');
    assert(req.user.role === role, 403, denied);
    next();
  };
}

const uuidPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
export const isId = value => typeof value === 'string' && uuidPattern.test(value);
export function id(value) {
  assert(isId(value), 404, 'This item could not be found.');
  return value;
}

export function field(value, label, max = 150) {
  assert(typeof value === 'string' && value.trim() && value.trim().length <= max, 400,
    `Enter ${label} (up to ${max} characters).`);
  return value.trim();
}

export function date(value, label) {
  const result = typeof value === 'string' ? new Date(value) : new Date(NaN);
  assert(Number.isFinite(result.getTime()), 400, `Enter a valid ${label}.`);
  return result;
}

const uploadMaxBytes = 5 * 1024 * 1024;
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: uploadMaxBytes + 1, files: 1, fields: 14, fieldSize: 24000 },
});

export async function uploadType(file, types, message) {
  assert(file?.buffer?.length && file.size <= uploadMaxBytes, 400, message);
  const result = await fileTypeFromBuffer(file.buffer).catch(() => null);
  assert(types.includes(result?.mime), 400, message);
  return result.mime;
}

export function seal(key, purpose, payload) {
  const content = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', key).update(purpose + '.' + content).digest('base64url');
  return content + '.' + signature;
}

export function unseal(key, purpose, token) {
  if (typeof token !== 'string' || token.length > 12000) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [content, signature] = parts;
  const expected = createHmac('sha256', key).update(purpose + '.' + content).digest('base64url');
  const supplied = Buffer.from(signature);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, Buffer.from(expected))) return null;
  try {
    return JSON.parse(Buffer.from(content, 'base64url').toString());
  } catch {
    return null;
  }
}
