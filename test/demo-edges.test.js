import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import test from 'node:test';
import { localServer, sampleReceipt } from '../qa/local-server.mjs';
import { all, one } from '../server/database.js';
import { seal } from '../server/http.js';

const day = 86_400_000;
const at = offset => new Date(Date.now() + offset).toISOString();
const limit = 5 * 1024 * 1024;
function eventForm(changes, poster = true) {
  const form = new FormData();
  const values = {
    title: 'Test Society Event', society: 'GIKI Test Society', category: 'Technology', description: 'Testing the event editor.',
    venue: 'Testing Lab', starts_at: at(day), booking_deadline: at(day - 900_000), price: '500', capacity: '5',
    receiving_account: 'Testing society account', account_key: 'TEST123', payment_contact: 'test@example.invalid',
  };
  for (const [name, value] of Object.entries(values)) form.set(name, changes[name] ?? value);
  if (poster) form.set('poster', new Blob([sampleReceipt], { type: 'image/png' }), 'poster.png');
  return form;
}

function pdf() {
  let content = '%PDF-1.4\n';
  const positions = [0];
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>',
    '<< /Length 4 >>\nstream\nq\nQ\nendstream',
  ];
  for (const [index, object] of objects.entries()) {
    positions.push(content.length);
    content += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
  }
  const xref = content.length;
  content += 'xref\n0 5\n0000000000 65535 f \n';
  for (const position of positions.slice(1)) content += String(position).padStart(10, '0') + ' 00000 n \n';
  return Buffer.from(content + 'trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
}

test('schedule constraints, submission retries, file boundaries and staff authorization', { timeout: 40_000 }, async t => {
  const { request, login, origin } = await localServer(t);
  const organizer = await login('organizer');
  const attendee = await login('attendee');
  const gate = await login('gate');
  const admin = await login('admin');
  const initial = (await (await request('/events')).json())[0];
  const create = (body, user = organizer) => request('/organizer/events', { ...user, method: 'POST', body });
  async function invalid(response, pattern) {
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, pattern);
  }
  await invalid(await create(eventForm({ starts_at: at(-day), booking_deadline: at(-day - 900_000) })), /Event date and time must be in the future/);
  await invalid(await create(eventForm({ booking_deadline: at(-day) })), /Booking deadline must be in the future/);
  await invalid(await create(eventForm({ booking_deadline: at(day * 2) })), /at or before the event starts/);
  await invalid(await create(eventForm({ price: '0' })), /positive ticket price/);
  await invalid(await create(eventForm({ capacity: '1.5' })), /whole-number capacity/);
  await invalid(await create(eventForm({}, false)), /Add a poster/);
  assert.equal((await create(eventForm({}), attendee)).status, 403);
  const editedPast = await request('/organizer/events/' + initial.id, {
    ...organizer, method: 'PUT', body: eventForm({ starts_at: at(-day), booking_deadline: at(-day - 900_000) }, false),
  });
  await invalid(editedPast, /Event date and time must be in the future/);
  assert.equal((await (await request('/events/' + initial.id)).json()).starts_at, initial.starts_at);

  const deadline = Date.now() + 4000;
  const fast = await create(eventForm({ booking_deadline: new Date(deadline).toISOString() }));
  assert.equal(fast.status, 201);
  const fastId = (await fast.json()).id;
  const publish = id => request('/organizer/events/' + id + '/status', {
    ...organizer, method: 'POST', body: { status: 'published' },
  });
  const expiredDraft = await create(eventForm({ booking_deadline: new Date(deadline).toISOString() }));
  assert.equal(expiredDraft.status, 201);
  const expiredDraftId = (await expiredDraft.json()).id;
  assert.equal((await publish(fastId)).status, 204);
  const formFor = id => request('/events/' + id + '/booking-form', attendee);
  const quote = await (await formFor(fastId)).json();
  assert.ok(quote.quote);

  const newForm = await (await formFor(initial.id)).json();
  const book = (id, token, file, name) => {
    const body = new FormData();
    body.set('quote', token);
    body.set('payment_reference', 'TEST-REF-44');
    body.set('receipt', new Blob([file]), name);
    return request('/events/' + id + '/bookings', { ...attendee, method: 'POST', body });
  };
  const pdfReceipt = pdf();
  const maxSizePdf = Buffer.concat([pdfReceipt, Buffer.alloc(limit - pdfReceipt.length, 32)]);
  const accepted = await book(initial.id, newForm.quote, maxSizePdf, 'exact-limit.pdf');
  assert.equal(accepted.status, 201, await accepted.clone().text());
  const booking = await accepted.json();
  const receipt = await request('/receipts/' + booking.id + '?view=1', attendee);
  assert.equal(receipt.headers.get('content-type'), 'application/pdf');
  assert.equal((await receipt.arrayBuffer()).byteLength, limit);
  const retried = await book(initial.id, newForm.quote, pdfReceipt, 'retry.pdf');
  assert.equal((await retried.json()).id, booking.id);
  const current = await (await request('/my/bookings', attendee)).json();
  assert.equal(current.filter(item => item.event_id === initial.id).length, 1);
  await setTimeout(Math.max(0, deadline - Date.now() + 30));
  assert.equal((await formFor(fastId)).status, 409);
  assert.equal((await book(fastId, quote.quote, pdfReceipt, 'closed.pdf')).status, 409);
  await invalid(await publish(expiredDraftId), /Booking deadline must be in the future/);

  const changeRole = role => request('/admin/users/' + gate.user.id + '/role', {
    ...admin, method: 'PATCH', body: { role },
  });
  assert.equal((await changeRole('attendee')).status, 204);
  assert.equal((await request('/receipts/' + booking.id, gate)).status, 404);
  assert.equal((await changeRole('organizer')).status, 204);
  assert.equal((await request('/organizer/events/' + initial.id + '/queue', gate)).status, 403);
  assert.equal((await request('/receipts/' + booking.id, gate)).status, 404);
  assert.equal((await request('/organizer/events/' + initial.id, {
    ...gate, method: 'PUT', body: eventForm({}, false),
  })).status, 403);
  assert.equal((await changeRole('gate')).status, 204);
  assert.equal((await (await request('/gate/events', gate)).json()).length, 0);
  assert.equal((await request('/gate/events/' + initial.id + '/scan', {
    ...gate, method: 'POST', body: { attempt: randomUUID(), credential: 'invalid' },
  })).status, 403);
  const foreign = await fetch(origin + '/api/auth/logout', { method: 'POST', headers: { Origin: 'https://example.invalid', Cookie: gate.cookie } });
  assert.equal(foreign.status, 403);
  assert.equal((await request('/auth/logout', { ...gate, method: 'POST' })).status, 204);
  assert.equal((await request('/gate/events', gate)).status, 401);
});

test('500-ticket fixture and 100 validation requests across five clients', { timeout: 45_000 }, async t => {
  let eventId;
  let ticketIds;
  const { request, login, directory } = await localServer(t, { prepare: async db => {
    eventId = (await one(db, 'SELECT id FROM events ORDER BY starts_at LIMIT 1')).id;
    await db.query('UPDATE events SET capacity=500 WHERE id=$1', [eventId]);
    const user = await one(db, "SELECT id FROM users WHERE google_id='demo-attendee'");
    ticketIds = (await all(db, `WITH issued AS (
      INSERT INTO bookings (id,user_id,event_id,payment_reference,reference_key,amount,receiving_account,account_key,status)
      SELECT gen_random_uuid(),$1,$2,'LOAD-' || n,'load-' || n,600,'Sample account','demo-load','approved'
      FROM generate_series(1,500) AS n RETURNING id
    ) INSERT INTO tickets (id,booking_id) SELECT gen_random_uuid(),id FROM issued RETURNING id`, [user.id, eventId]))
      .map(ticket => ticket.id);
  } });
  assert.equal(ticketIds.length, 500);
  const key = (await readFile(join(directory, 'demo-signing-key'), 'utf8')).trim();
  const devices = await Promise.all(Array.from({ length: 5 }, () => login('gate')));
  const durations = await Promise.all(devices.map(async (device, deviceIndex) => {
    const samples = [];
    for (const id of ticketIds.slice(deviceIndex * 20, (deviceIndex + 1) * 20)) {
      const credential = seal(key, 'gate-ticket', { ticket: id, event: eventId });
      const start = performance.now();
      const response = await request('/gate/events/' + eventId + '/scan', {
        ...device, method: 'POST', body: { attempt: randomUUID(), credential },
      });
      assert.equal(response.status, 200);
      assert.ok((await response.json()).accepted);
      samples.push(performance.now() - start);
    }
    return samples;
  }));
  const sorted = durations.flat().sort((a, b) => a - b);
  assert.equal(sorted.length, 100);
  assert.ok(sorted[94] <= 3000);
  const organizer = await login('organizer');
  const records = await (await request('/organizer/events/' + eventId + '/records', organizer)).json();
  assert.equal(records.approved, 500);
  assert.equal(records.admissions, 100);
  t.diagnostic(`All 100 accepted. Local API round trip p95 ${Math.round(sorted[94])} ms, maximum ${Math.round(sorted.at(-1))} ms.`);
});

test('an event edit preserves existing payment records and invalidates stale payment instructions', { timeout: 25_000 }, async t => {
  const { request, login } = await localServer(t);
  const attendee = await login('attendee');
  const organizer = await login('organizer');
  const event = (await (await request('/organizer/events', organizer)).json())[0];
  const eventPath = '/events/' + event.id;
  const paymentForm = async () => (await request(eventPath + '/booking-form', attendee)).json();
  const book = (quote, reference) => {
    const body = new FormData();
    body.set('quote', quote);
    body.set('payment_reference', reference);
    body.set('receipt', new Blob([sampleReceipt], { type: 'image/png' }), 'receipt.png');
    return request(eventPath + '/bookings', { ...attendee, method: 'POST', body });
  };

  const oldForm = await paymentForm();
  const booked = await book(oldForm.quote, 'ORIGINAL');
  assert.equal(booked.status, 201);
  const original = await booked.json();
  const stale = await paymentForm();
  const changed = await request('/organizer/events/' + event.id, {
    ...organizer, method: 'PUT',
    body: eventForm({
      ...event, price: String(event.price + 100), account_key: 'changed-account',
      receiving_account: 'New account instructions', payment_contact: 'payments@example.invalid',
    }, false),
  });
  assert.equal(changed.status, 200);

  const replay = await book(oldForm.quote, 'ORIGINAL');
  assert.equal((await replay.json()).id, original.id);
  const staleSubmission = await book(stale.quote, 'STALE-TERMS');
  assert.equal(staleSubmission.status, 409);
  assert.match((await staleSubmission.json()).error, /price or receiving account changed/);
  const refreshed = await paymentForm();
  assert.equal(refreshed.payment_contact, 'payments@example.invalid');
  assert.equal((await book(refreshed.quote, 'CURRENT-TERMS')).status, 201);
  const bookings = await (await request('/my/bookings', attendee)).json();
  const previous = bookings.find(booking => booking.id === original.id);
  const current = bookings.find(booking => booking.payment_reference === 'CURRENT-TERMS');
  assert.equal(bookings.length, 2);
  assert.equal(previous.amount, oldForm.price);
  assert.equal(previous.receiving_account, oldForm.receiving_account);
  assert.equal(current.amount, refreshed.price);
  assert.equal(current.receiving_account, 'New account instructions');
});

test('Google sign-in redirect, local return target and mismatched callback state', { timeout: 25_000 }, async t => {
  const { request, origin } = await localServer(t, { google: true });
  const info = await (await request('/session')).json();
  assert.deepEqual(info, { user: null, demo: false, googleEnabled: true });
  const redirect = await request('/auth/google?next=%2Fmy%2Ftickets', { redirect: 'manual' });
  assert.equal(redirect.status, 302);
  const target = new URL(redirect.headers.get('location'));
  assert.equal(target.origin, 'https://accounts.google.com');
  assert.equal(target.searchParams.get('response_type'), 'code');
  assert.equal(target.searchParams.get('redirect_uri'), origin + '/api/auth/google/callback');
  assert.deepEqual(target.searchParams.get('scope').split(' '), ['openid', 'email', 'profile']);
  assert.ok(target.searchParams.get('nonce'));
  const cookie = redirect.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/i);
  const refused = await request('/auth/google/callback?state=incorrect&code=fixture', {
    cookie: cookie.split(';')[0], redirect: 'manual',
  });
  const fallback = new URL(refused.headers.get('location'), origin);
  assert.equal(fallback.pathname, '/sign-in');
  assert.equal(fallback.searchParams.get('next'), '/my/tickets');
  assert.equal(fallback.searchParams.get('error'), 'google');
  assert.equal((await request('/auth/demo', { method: 'POST', body: { role: 'attendee' } })).status, 404);
  assert.equal((await request('/my/tickets')).status, 401);
});
