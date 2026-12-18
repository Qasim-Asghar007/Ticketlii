import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright';
import { localServer, sampleReceipt } from './local-server.mjs';

const title = 'Demo Tomorrow Robotics Workshop';
const png = { name: 'sample.png', mimeType: 'image/png', buffer: sampleReceipt };
const campusTime = hours => new Date(Date.now() + (hours + 5) * 3600000).toISOString().slice(0, 16);
const heading = (page, name) => page.getByRole('heading', { name, exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const visible = locator => locator.waitFor({ state: 'visible' });

async function checkAccessibility(t, page, screen) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  assert.deepEqual(results.violations.map(item => ({
    rule: item.id, elements: item.nodes.map(node => ({ target: node.target, reason: node.failureSummary })),
  })), [], screen);
  const dimensions = await page.evaluate(() => ({ width: innerWidth, content: document.documentElement.scrollWidth }));
  assert.equal(dimensions.content, dimensions.width, screen + ' should fit its viewport');
  t.diagnostic(screen + ' passed axe and reflow checks');
}

function pageFor(context, failures) {
  return context.newPage().then(page => {
    page.on('pageerror', error => failures.push(error.message));
    page.setDefaultTimeout(9000);
    return page;
  });
}

async function checkCamera(directory, origin, gateContext, gate, ticket, failures) {
  const frame = await gate.evaluate(async png64 => {
    const bytes = Uint8Array.from(atob(png64), character => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    const context = canvas.getContext('2d');
    context.fillStyle = 'white';
    context.fillRect(0, 0, 640, 480);
    context.drawImage(bitmap, 150, 70, 340, 340);
    bitmap.close();
    return Array.from(context.getImageData(0, 0, 640, 480).data.filter((_, index) => index % 4 === 0));
  }, ticket.buffer.toString('base64'));
  const file = join(directory, 'camera-feed.y4m');
  await writeFile(file, Buffer.concat([
    Buffer.from('YUV4MPEG2 W640 H480 F15:1 Ip A1:1 C420jpeg\nFRAME\n'),
    Buffer.from(frame), Buffer.alloc(320 * 240 * 2, 128),
  ]));
  const browser = await chromium.launch({
    channel: process.env.TICKETLII_BROWSER_CHANNEL || 'chrome',
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + file],
  });
  try {
    const context = await browser.newContext({ storageState: await gateContext.storageState(), permissions: ['camera'] });
    const camera = await pageFor(context, failures);
    await camera.goto(origin + '/gate');
    await camera.getByRole('combobox').selectOption({ label: title });
    await button(camera, 'Start camera').click();
    await visible(camera.getByText('This ticket has already been used.'));
    assert.equal(await camera.locator('video').count(), 0);
  } finally { await browser.close(); }
}

test('demo rehearsal across visitor, attendee, organizer, administrator and gate staff', { timeout: 150_000 }, async t => {
  const { origin, directory } = await localServer(t);
  const failures = [];
  const browser = await chromium.launch({ channel: process.env.TICKETLII_BROWSER_CHANNEL || 'chrome' });
  t.after(() => browser.close());
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 940 }, timezoneId: 'America/New_York' });
  const phone = await browser.newContext({ viewport: { width: 320, height: 800 }, isMobile: true, hasTouch: true });
  const adminContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const gateContext = await browser.newContext({ viewport: { width: 320, height: 800 }, isMobile: true, hasTouch: true });
  const [organizer, attendee, admin, gate] = await Promise.all(
    [desktop, phone, adminContext, gateContext].map(context => pageFor(context, failures)),
  );
  const open = (page, path) => page.goto(origin + path);
  async function signIn(page, role, destination) {
    await open(page, '/sign-in');
    await button(page, role).click();
    await page.waitForURL(origin + destination);
  }

  await open(attendee, '/');
  await visible(heading(attendee, 'Battle of the Bands'));
  assert.equal(await attendee.locator('.event-card').count(), 3);
  await attendee.keyboard.press('Tab');
  assert.equal(await attendee.locator(':focus').innerText(), 'Skip to content');
  await attendee.keyboard.press('Enter');
  assert.equal(await attendee.locator(':focus').getAttribute('id'), 'main');
  await attendee.getByRole('link', { name: 'Explore events' }).click();
  assert.equal(await attendee.locator(':focus').getAttribute('id'), 'events');
  await attendee.getByRole('searchbox').fill('engineering labs');
  await visible(heading(attendee, 'Build Night'));
  assert.equal(await attendee.locator('.event-card').count(), 1);
  await button(attendee, 'Clear').click();
  await attendee.getByLabel('Society', { exact: true }).selectOption('GIKI Music Society');
  assert.equal(await attendee.locator('.event-card').count(), 1);
  await button(attendee, 'Any date').click();
  await attendee.getByLabel('From date').fill('2099-01-01');
  await visible(heading(attendee, 'No matching events'));
  await attendee.getByLabel('From date').focus();
  await attendee.keyboard.press('Escape');
  assert.equal(await attendee.locator(':focus').getAttribute('aria-expanded'), 'false');
  await button(attendee, 'Clear').click();
  assert.equal(await attendee.locator('.event-card').count(), 3);
  await checkAccessibility(t, attendee, '320px event catalogue');
  await open(attendee, '/privacy');
  await visible(heading(attendee, 'Privacy notice'));
  await checkAccessibility(t, attendee, 'Privacy notice');

  await signIn(organizer, 'Organizer', '/organizer');
  await checkAccessibility(t, organizer, 'Organizer dashboard');
  await organizer.getByRole('link', { name: 'New event' }).click();
  const fields = {
    'Event title': title, Society: 'GIKI Robotics Society', Description: 'A hands-on campus robotics workshop for the project demo.',
    'Campus venue': 'Faculty Lab 2', 'Ticket price (PKR)': '250', Capacity: '2',
    'Receiving account instructions': 'Sample receiving account',
    'Receiving account identifier': 'QA-SOCIETY-1', 'Payment contact': 'robotics@example.invalid',
    'Event date and time (PKT)': campusTime(-24), 'Booking deadline (PKT)': campusTime(-25),
  };
  for (const [label, value] of Object.entries(fields)) await organizer.getByLabel(label, { exact: true }).fill(value);
  await organizer.getByLabel('Category', { exact: true }).selectOption('Technology');
  const poster = organizer.locator('input[name=poster]');
  await button(organizer, 'Save draft').click();
  assert.ok(await poster.evaluate(input => input.validity.valueMissing));
  await poster.setInputFiles(png);
  await button(organizer, 'Save draft').click();
  await visible(organizer.getByRole('alert').getByText('Choose an event date and time in the future.'));
  assert.equal(await organizer.locator(':focus').getAttribute('name'), 'starts_at');
  await organizer.getByLabel('Event date and time (PKT)', { exact: true }).fill(campusTime(24));
  await button(organizer, 'Save draft').click();
  await visible(organizer.getByRole('alert').getByText('Choose a booking deadline in the future.'));
  await organizer.getByLabel('Booking deadline (PKT)', { exact: true }).fill(campusTime(26));
  await button(organizer, 'Save draft').click();
  await visible(organizer.getByRole('alert').getByText('Choose a deadline at or before the event starts.'));
  await checkAccessibility(t, organizer, 'Event editor with date validation error');
  await organizer.getByLabel('Booking deadline (PKT)', { exact: true }).fill(campusTime(23));
  await button(organizer, 'Save draft').click();
  await visible(organizer.getByText('Draft saved. Publish it when you’re ready.'));
  const eventRow = organizer.locator('article').filter({ has: heading(organizer, title) });
  const edit = await eventRow.getByRole('link', { name: 'Edit', exact: true }).getAttribute('href');
  const id = edit.split('/')[2];
  const eventPath = '/events/' + id;
  assert.equal((await attendee.request.get(origin + '/api' + eventPath)).status(), 404);
  assert.equal((await attendee.request.get(origin + '/api' + eventPath + '/poster')).status(), 404);
  await open(organizer, edit);
  await organizer.getByLabel('Campus venue', { exact: true }).fill('Robotics Lab 3');
  assert.equal(await button(organizer, 'Publish event').isDisabled(), true);
  await button(organizer, 'Save changes').click();
  await visible(organizer.getByText('Event changes saved.'));
  await open(organizer, edit);
  await button(organizer, 'Publish event').click();
  await visible(organizer.getByText('Event published and visible in Explore.'));
  await open(attendee, eventPath);
  await visible(heading(attendee, title));
  await visible(attendee.getByText('Robotics Lab 3, GIK Institute', { exact: true }));
  await checkAccessibility(t, attendee, '320px published event');

  await attendee.getByRole('link', { name: 'Book ticket', exact: true }).click();
  await attendee.waitForURL('**/sign-in?*');
  await visible(button(attendee, 'Attendee'));
  await checkAccessibility(t, attendee, 'Sign-in and return to booking');
  await button(attendee, 'Attendee').click();
  await attendee.waitForURL(origin + eventPath + '/book');
  await visible(attendee.getByText('Sample receiving account', { exact: true }));
  const sampleDownload = attendee.waitForEvent('download');
  await attendee.getByRole('link', { name: 'download a sample receipt' }).click();
  assert.equal((await sampleDownload).suggestedFilename(), 'sample-receipt.png');
  const upload = attendee.getByLabel('Payment receipt', { exact: true });
  await attendee.getByLabel('Payment reference').fill('BROWSER-APPROVE-1');
  await upload.setInputFiles({ ...png, buffer: Buffer.from('not an image') });
  await button(attendee, 'Submit booking request').click();
  await visible(attendee.getByRole('alert').getByText('Attach a PDF, JPEG or PNG receipt up to 5 MB.'));
  await checkAccessibility(t, attendee, '320px booking form and receipt validation');
  await upload.setInputFiles(png);
  await button(attendee, 'Submit booking request').click();
  await visible(attendee.getByText('Booking request submitted.', { exact: true }));
  await visible(attendee.getByText('Pending review. This is not a ticket.', { exact: true }));
  assert.equal(await attendee.locator('.booking-row').count(), 1);
  const [receiptUrl] = await attendee.getByRole('link', { name: 'Receipt', exact: true }).evaluateAll(links => links.map(link => link.href));
  assert.match((await attendee.request.get(receiptUrl)).headers()['content-disposition'], /^attachment/);
  await open(attendee, '/my/tickets');
  await visible(heading(attendee, 'No tickets yet'));

  const jpeg = await attendee.evaluate(() => document.createElement('canvas').toDataURL('image/jpeg').split(',')[1]);
  async function anotherBooking(reference, receipt) {
    await open(attendee, eventPath + '/book');
    await attendee.getByLabel('Payment reference').fill(reference);
    await attendee.getByLabel('Payment receipt', { exact: true }).setInputFiles(receipt);
    await button(attendee, 'Submit booking request').click();
    await visible(attendee.getByText('Booking request submitted.', { exact: true }));
  }
  await anotherBooking('BROWSER-APPROVE-2', { name: 'receipt.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
  await anotherBooking('BROWSER-REJECT', png);
  await checkAccessibility(t, attendee, '320px booking history');

  await open(organizer, '/organizer/' + id + '/review');
  const card = reference => organizer.locator('article').filter({ hasText: reference });
  const first = card('BROWSER-APPROVE-1');
  await visible(first);
  assert.equal(await first.getByRole('button', { name: 'Approve and issue ticket' }).isDisabled(), true);
  const reviewReceipt = await first.getByRole('link', { name: 'Open receipt' }).getAttribute('href');
  assert.match((await organizer.request.get(origin + reviewReceipt)).headers()['content-disposition'], /^inline/);
  await checkAccessibility(t, organizer, 'Organizer payment queue');
  const rejected = card('BROWSER-REJECT');
  await rejected.getByRole('button', { name: 'Reject request', exact: true }).click();
  assert.equal(await rejected.getByRole('button', { name: 'Confirm rejection' }).isDisabled(), true);
  await rejected.getByLabel('Reason shown to the attendee').fill('The transfer was not found in the society account.');
  await rejected.getByRole('button', { name: 'Confirm rejection' }).click();
  await rejected.waitFor({ state: 'hidden' });
  for (const reference of ['BROWSER-APPROVE-1', 'BROWSER-APPROVE-2']) {
    const row = card(reference);
    await row.getByRole('checkbox').check();
    await row.getByRole('button', { name: 'Approve and issue ticket' }).click();
    await row.waitFor({ state: 'hidden' });
  }
  await visible(heading(organizer, 'No pending requests'));
  await open(organizer, edit);
  await organizer.getByLabel('Capacity', { exact: true }).fill('1');
  await button(organizer, 'Save changes').click();
  await visible(organizer.getByRole('alert').getByText('Capacity cannot be lower than the approved ticket count.'));
  await open(attendee, eventPath);
  await visible(attendee.getByText('Sold out', { exact: true }));
  assert.equal(await attendee.getByRole('link', { name: 'Book ticket', exact: true }).count(), 0);
  await open(attendee, eventPath + '/book');
  await visible(attendee.getByRole('alert').getByText('This event is sold out.'));
  await open(attendee, '/my/bookings');
  await visible(attendee.getByText(/The transfer was not found/));
  await visible(attendee.getByText(/robotics@example.invalid/).first());
  await open(attendee, '/my/tickets');
  await visible(attendee.getByAltText('Entry QR code for ' + title).last());
  const ticketUrls = await attendee.getByAltText('Entry QR code for ' + title).evaluateAll(images => images.map(image => image.src));
  assert.equal(ticketUrls.length, 2);
  const tickets = await Promise.all(ticketUrls.map(async (url, index) => {
    const response = await attendee.request.get(url);
    assert.equal(response.status(), 200);
    return { name: 'entry-' + index + '.png', mimeType: 'image/png', buffer: await response.body() };
  }));
  await checkAccessibility(t, attendee, '320px attendee QR tickets');

  await signIn(gate, 'Gate staff', '/gate');
  const selector = gate.getByRole('combobox');
  await visible(selector);
  assert.equal(await selector.getByRole('option', { name: title, exact: true }).count(), 0);
  assert.equal((await gate.request.get(receiptUrl)).status(), 404);
  assert.equal((await gate.request.get(ticketUrls[0])).status(), 403);

  await signIn(admin, 'Administrator', '/admin');
  await admin.getByRole('searchbox').fill('gate@ticketlii.example');
  await visible(heading(admin, 'Sara Ahmed'));
  await checkAccessibility(t, admin, 'Administrator users and assignments');
  await admin.getByRole('checkbox', { name: new RegExp(title) }).click();
  await visible(admin.getByText('Gate access assigned.'));
  await admin.getByRole('searchbox').fill('organizer@ticketlii.example');
  await admin.getByLabel('Role for Hamza Ali').selectOption('attendee');
  await visible(admin.getByText('Role updated.'));
  await admin.getByLabel('Role for Hamza Ali').selectOption('organizer');
  await visible(admin.getByText('Role updated.'));
  await open(gate, '/gate');
  await selector.selectOption({ label: 'Build Night' });
  const image = gate.getByLabel('Scan QR image', { exact: true });
  await image.setInputFiles({ ...png, buffer: Buffer.from('not a real image') });
  await visible(gate.getByRole('alert').getByText('This image could not be opened.'));
  const noQr = await gate.request.get(origin + '/demo/sample-receipt.png');
  assert.equal(noQr.status(), 200);
  await image.setInputFiles({ ...png, buffer: await noQr.body() });
  await visible(gate.getByRole('alert').getByText('No QR code was found in the image.'));
  await image.setInputFiles(tickets[0]);
  await visible(gate.getByText('This ticket is for another event.'));
  await selector.selectOption({ label: title });
  const scanUrl = '**/api/gate/events/' + id + '/scan';
  const original = gate.waitForRequest(scanUrl);
  await gate.route(scanUrl, route => route.abort('failed'), { times: 1 });
  await image.setInputFiles(tickets[0]);
  const originalAttempt = (await original).postDataJSON().attempt;
  await visible(gate.getByRole('alert').getByText('No result. Pause entry.'));
  await gate.route(scanUrl, async route => {
    assert.equal(route.request().postDataJSON().attempt, originalAttempt);
    const reply = await route.fetch();
    assert.equal((await reply.json()).accepted, true);
    await route.abort('failed');
  }, { times: 1 });
  await button(gate, 'Check last scan').click();
  await visible(gate.getByRole('alert').getByText('No result. Pause entry.'));
  await checkAccessibility(t, gate, '320px scanner after a lost response');
  await gate.reload();
  await visible(button(gate, 'Check last scan'));
  const retry = gate.waitForRequest(scanUrl);
  await button(gate, 'Check last scan').click();
  assert.equal((await retry).postDataJSON().attempt, originalAttempt);
  await visible(heading(gate, 'Accepted'));
  await checkAccessibility(t, gate, '320px scanner acceptance');
  await image.setInputFiles(tickets[0]);
  await visible(gate.getByText('This ticket has already been used.'));
  await checkCamera(directory, origin, gateContext, gate, tickets[0], failures);
  t.diagnostic('A simulated rear-camera feed decoded the QR, displayed the Used decision and stopped the camera.');

  const recordsPath = '/organizer/' + id + '/records';
  await open(organizer, recordsPath);
  await visible(heading(organizer, 'Event records'));
  const download = organizer.waitForEvent('download');
  await organizer.getByRole('link', { name: 'Download CSV' }).click();
  const csv = await readFile(await (await download).path(), 'utf8');
  assert.equal(csv.trim().split(/\r?\n/)[1], '2,0,1,500,1');
  await checkAccessibility(t, organizer, 'Organizer records and CSV');

  await open(organizer, edit);
  organizer.once('dialog', dialog => dialog.dismiss());
  await button(organizer, 'Cancel event').click();
  await visible(heading(organizer, 'Edit event'));
  organizer.once('dialog', dialog => dialog.accept());
  await button(organizer, 'Cancel event').click();
  await visible(organizer.getByText(/Event cancelled. Its active tickets/));
  await open(attendee, eventPath);
  await visible(attendee.getByText('Cancelled', { exact: true }));
  await open(attendee, '/my/tickets');
  await visible(attendee.locator('.digital-ticket').getByText('Cancelled', { exact: true }));
  const afterCancellation = await (await attendee.request.get(origin + '/api/my/tickets')).json();
  assert.deepEqual(afterCancellation.map(ticket => ticket.status).sort(), ['cancelled', 'used']);
  await image.setInputFiles(tickets[1]);
  await visible(gate.getByText('Event or ticket cancelled.'));

  await button(admin, 'Receipt retention').click();
  const retention = admin.locator('article').filter({ has: heading(admin, title) });
  await visible(retention.getByText('3 receipt files · Cancelled', { exact: true }));
  await checkAccessibility(t, admin, 'Administrator receipt retention');
  admin.once('dialog', dialog => dialog.dismiss());
  await retention.getByRole('button', { name: 'Remove all' }).click();
  await visible(retention.getByText('3 receipt files · Cancelled', { exact: true }));
  admin.once('dialog', dialog => dialog.accept());
  await retention.getByRole('button', { name: 'Remove', exact: true }).first().click();
  await visible(retention.getByText('2 receipt files · Cancelled', { exact: true }));
  admin.once('dialog', dialog => dialog.accept());
  await retention.getByRole('button', { name: 'Remove all' }).click();
  await visible(heading(admin, 'No receipt files to remove'));
  assert.equal((await attendee.request.get(receiptUrl)).status(), 404);
  const retainedTotals = await organizer.request.get(origin + '/api/organizer/events/' + id + '/records');
  assert.equal(retainedTotals.status(), 200);
  assert.deepEqual(await retainedTotals.json(), { approved: 2, pending: 0, rejected: 1, approved_value: '500', admissions: 1 });
  await button(admin, 'Audit log').click();
  await admin.getByLabel('Action', { exact: true }).selectOption('admission');
  await visible(admin.locator('.audit-entry').getByText('Admission recorded'));
  assert.equal(await admin.locator('.audit-entry').count(), 1);
  await admin.getByLabel('From date', { exact: true }).fill('2099-01-01');
  await visible(heading(admin, 'No matching audit entries'));
  await admin.getByLabel('From date', { exact: true }).fill('');
  await admin.getByLabel('Action', { exact: true }).selectOption('receipt_removed');
  await visible(admin.locator('.audit-entry').first());
  assert.equal(await admin.locator('.audit-entry').count(), 3);
  await checkAccessibility(t, admin, 'Administrator filtered audit log');
  await button(admin, 'Users & roles').click();
  await admin.getByRole('searchbox').fill('gate@ticketlii.example');
  await admin.getByRole('checkbox', { name: new RegExp(title) }).click();
  await visible(admin.getByText('Gate access removed.'));
  await open(gate, '/gate');
  await visible(selector);
  assert.equal(await selector.getByRole('option', { name: new RegExp(title) }).count(), 0);

  const menu = attendee.getByRole('button', { name: /Account menu for/ });
  await menu.click();
  await button(attendee, 'Sign out').focus();
  await attendee.keyboard.press('Escape');
  assert.equal(await attendee.locator(':focus').getAttribute('aria-expanded'), 'false');
  await menu.click();
  await button(attendee, 'Sign out').click();
  await attendee.waitForURL(origin + '/');
  await open(attendee, '/my/tickets');
  await attendee.waitForURL('**/sign-in?*');
  assert.deepEqual(failures, []);
});

test('Microsoft Edge mobile-width catalogue smoke check', { timeout: 35_000, skip: process.platform !== 'win32' }, async t => {
  const { origin } = await localServer(t);
  const browser = await chromium.launch({ channel: 'msedge' });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(origin);
  await visible(heading(page, 'Battle of the Bands'));
  await page.getByRole('link', { name: 'Explore events' }).click();
  assert.equal(await page.locator(':focus').getAttribute('id'), 'events');
  await checkAccessibility(t, page, '390px Edge catalogue');
});
