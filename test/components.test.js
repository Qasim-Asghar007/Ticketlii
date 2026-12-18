import assert from 'node:assert/strict';
import test from 'node:test';
import { sampleReceipt } from '../qa/local-server.mjs';
import { validateSchedule } from '../server/events.js';
import { field, seal, unseal, uploadType } from '../server/http.js';

test('schedule policy checks future and ordered dates while preserving historical dates', () => {
  const now = Date.parse('2026-12-18T10:00:00Z');
  const yesterday = new Date(now - 86_400_000);
  const tomorrow = new Date(now + 86_400_000);
  const cutoff = new Date(now + 3_600_000);
  assert.doesNotThrow(() => validateSchedule(tomorrow, cutoff, undefined, now));
  assert.doesNotThrow(() => validateSchedule(tomorrow, tomorrow, undefined, now));
  assert.throws(() => validateSchedule(yesterday, yesterday, undefined, now), { status: 400, message: /Event date/ });
  assert.throws(() => validateSchedule(tomorrow, yesterday, undefined, now), { status: 400, message: /Booking deadline/ });
  assert.throws(() => validateSchedule(cutoff, tomorrow, undefined, now), { status: 400, message: /at or before/ });
  assert.doesNotThrow(() => validateSchedule(yesterday, yesterday, {
    starts_at: yesterday.toISOString(), booking_deadline: yesterday.toISOString(),
  }, now));
});

test('booking references must be present and receipt validation uses file content', async () => {
  assert.equal(field('  REF-41  ', 'a payment reference'), 'REF-41');
  assert.throws(() => field('   ', 'a payment reference'), { status: 400 });
  assert.throws(() => field('x'.repeat(151), 'a payment reference'), { status: 400 });
  const image = { buffer: sampleReceipt, size: sampleReceipt.length };
  assert.equal(await uploadType(image, ['image/png'], 'Invalid receipt'), 'image/png');
  await assert.rejects(uploadType(image, ['application/pdf'], 'Invalid receipt'), { status: 400 });
  await assert.rejects(uploadType({ ...image, size: 5 * 1024 * 1024 + 1 }, ['image/png'], 'Invalid receipt'), { status: 400 });
});

test('a signed ticket round-trips only with the issuing key, unchanged content and correct purpose', () => {
  const key = 'testing-only key for signing a synthetic credential';
  const payload = { event: 'test-event', ticket: 'test-ticket' };
  const token = seal(key, 'gate-ticket', payload);
  assert.deepEqual(unseal(key, 'gate-ticket', token), payload);
  assert.equal(unseal(key, 'booking-form', token), null);
  assert.equal(unseal('another testing key', 'gate-ticket', token), null);
  const [, signature] = token.split('.');
  const changed = Buffer.from(JSON.stringify({ ...payload, event: 'different-event' })).toString('base64url');
  assert.equal(unseal(key, 'gate-ticket', changed + '.' + signature), null);
});
