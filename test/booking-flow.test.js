import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { localServer, sampleReceipt as receipt } from '../qa/local-server.mjs';
import { seal } from '../server/http.js';

test('approval, receipt privacy and single-use gate admission', { timeout: 35_000 }, async t => {
  const { directory, request, login: as, logs } = await localServer(t);
  const attendee = await as('attendee');
  const organizer = await as('organizer');
  const gate = await as('gate');
  const admin = await as('admin');
  const publicEvents = await (await request('/events')).json();
  const event = publicEvents[0];
  const seed = (await (await request('/organizer/events', organizer)).json()).find(item => item.id === event.id);
  const body = new FormData();
  for (const name of ['title', 'society', 'category', 'description', 'venue', 'starts_at', 'booking_deadline',
    'price', 'receiving_account', 'account_key', 'payment_contact']) body.set(name, seed[name]);
  body.set('capacity', '1');
  const eventEdit = await request('/organizer/events/' + event.id, { ...organizer, method: 'PUT', body });
  assert.equal(eventEdit.status, 200, logs());

  async function quoteFor(eventId) {
    return (await (await request('/events/' + eventId + '/booking-form', attendee)).json()).quote;
  }

  async function book(reference, file = receipt, eventId = event.id, openQuote = null) {
    const form = new FormData();
    form.set('quote', openQuote || await quoteFor(eventId));
    form.set('payment_reference', reference);
    form.set('receipt', new Blob([file], { type: 'image/png' }), 'sample.png');
    return request('/events/' + eventId + '/bookings', { ...attendee, method: 'POST', body: form });
  }

  assert.equal((await book('Bad upload', Buffer.from('fake png'))).status, 400);
  assert.equal((await book('Oversized upload', Buffer.concat([receipt, Buffer.alloc(5 * 1024 * 1024)]))).status, 400);
  const first = await (await book('Concurrent-A')).json();
  const second = await (await book('Concurrent-B')).json();
  const alreadyOpen = await quoteFor(event.id);
  assert.ok(first.id && second.id, logs());
  assert.equal((await request('/receipts/' + first.id, attendee)).status, 200);
  assert.equal((await request('/receipts/' + first.id, organizer)).status, 200);
  assert.equal((await request('/receipts/' + first.id, admin)).status, 200);
  assert.equal((await request('/receipts/' + first.id, gate)).status, 404);
  assert.equal((await request('/receipts/' + first.id)).status, 401);
  assert.equal((await request('/organizer/events/' + event.id + '/queue', attendee)).status, 403);

  const approvals = await Promise.all([first, second].map(booking => request('/organizer/bookings/' + booking.id + '/review', {
    ...organizer, method: 'POST', body: { decision: 'approved', verified: true },
  })));
  assert.deepEqual(approvals.map(response => response.status).sort(), [204, 409], logs());
  assert.equal((await request('/events/' + event.id + '/booking-form', attendee)).status, 409);
  const late = await (await book('Already-open-form', receipt, event.id, alreadyOpen)).json();
  assert.equal(late.sold_out_alert, true);
  const rejection = await request('/organizer/bookings/' + late.id + '/review', {
    ...organizer, method: 'POST', body: { decision: 'rejected', reason: 'The event sold out.' },
  });
  assert.equal(rejection.status, 204);
  const bookings = await (await request('/my/bookings', attendee)).json();
  assert.equal(bookings.find(booking => booking.id === late.id).reject_reason, 'The event sold out.');

  const usedReference = bookings.find(booking => booking.status === 'approved').payment_reference;
  const duplicate = await (await book(usedReference, receipt, publicEvents[1].id)).json();
  const duplicateApproval = await request('/organizer/bookings/' + duplicate.id + '/review', {
    ...organizer, method: 'POST', body: { decision: 'approved', verified: true },
  });
  assert.equal(duplicateApproval.status, 409);
  assert.match((await duplicateApproval.json()).error, /already approved/);
  const [ticket] = await (await request('/my/tickets', attendee)).json();
  assert.equal(ticket.status, 'active');
  assert.equal((await request('/my/tickets/' + ticket.id + '/qr', gate)).status, 403);

  const key = (await readFile(join(directory, 'demo-signing-key'), 'utf8')).trim();
  const credential = seal(key, 'gate-ticket', { ticket: ticket.id, event: event.id });
  const scan = (attempt, selected = event.id, token = credential) => request('/gate/events/' + selected + '/scan', {
    ...gate, method: 'POST', body: { attempt, credential: token },
  }).then(response => response.json());
  assert.equal((await scan(randomUUID(), publicEvents[1].id)).accepted, false);
  assert.equal((await scan(randomUUID(), event.id, credential + 'x')).accepted, false);
  const attempts = await Promise.all(Array.from({ length: 5 }, async () => {
    const id = randomUUID();
    return { id, ...(await scan(id)) };
  }));
  assert.equal(attempts.filter(result => result.accepted).length, 1, JSON.stringify(attempts) + logs());
  assert.equal((await scan(attempts.find(result => result.accepted).id)).accepted, true);

  const records = await (await request('/organizer/events/' + event.id + '/records', organizer)).json();
  assert.deepEqual(records, { approved: 1, pending: 1, rejected: 1, approved_value: String(event.price), admissions: 1 });
  const cancellation = await request('/organizer/events/' + event.id + '/status', { ...organizer, method: 'POST', body: { status: 'cancelled' } });
  assert.equal(cancellation.status, 204, logs());
  assert.equal((await scan(randomUUID())).accepted, false);
  assert.equal((await request('/admin/events/' + event.id + '/receipts/' + first.id, { ...admin, method: 'DELETE' })).status, 200);
  assert.equal((await request('/receipts/' + first.id, attendee)).status, 404);
  assert.deepEqual(await (await request('/organizer/events/' + event.id + '/records', organizer)).json(), records);
});
