import { randomUUID } from 'node:crypto';
import { all, audit, one } from './database.js';
import { assert, date, denied, field, id, requireRole, upload, uploadType } from './http.js';

export const categories = ['Music', 'Technology', 'Arts & Culture', 'Sports', 'Talks & Workshops', 'Community'];
const publicWhere = "(e.status='published' OR (e.status='cancelled' AND e.was_published))";
const openColumns = `e.id,e.title,e.society,e.category,e.description,e.venue,e.starts_at,e.booking_deadline,e.price,e.capacity,e.status,
  CASE WHEN e.poster_type IS NOT NULL THEN '/api/events/' || e.id || '/poster' ELSE e.poster_asset END AS poster,
  (e.capacity-(SELECT count(*)::int FROM bookings WHERE event_id=e.id AND status='approved')) AS available`;

export async function approvedCount(db, eventId) {
  return (await one(db, "SELECT count(*)::int AS count FROM bookings WHERE event_id=$1 AND status='approved'", [eventId])).count;
}

export async function findEvent(db, eventId, lock = false) {
  const event = await one(db, `SELECT id, organizer_id, status, capacity, price, receiving_account,
    account_key, payment_contact, starts_at, booking_deadline FROM events WHERE id=$1` + (lock ? ' FOR UPDATE' : ''), [id(eventId)]);
  assert(event, 404, 'This event could not be found.');
  return event;
}

async function organizerEvent(db, eventId, userId, lock = false) {
  const event = await findEvent(db, eventId, lock);
  assert(event.organizer_id === userId, 403, denied);
  return event;
}

export function validateSchedule(starts, deadline, current, now = Date.now()) {
  assert(starts.getTime() > now || starts.getTime() === new Date(current?.starts_at).getTime(),
    400, 'Event date and time must be in the future (Pakistan time).');
  assert(deadline.getTime() > now || deadline.getTime() === new Date(current?.booking_deadline).getTime(),
    400, 'Booking deadline must be in the future (Pakistan time).');
  assert(deadline <= starts, 400, 'Booking deadline must be at or before the event starts.');
}

export function addEvents(api, db) {
  api.get('/events', async (_req, res) => {
    res.json(await all(db, `SELECT ${openColumns} FROM events e WHERE ${publicWhere} ORDER BY e.starts_at, e.title`));
  });

  api.get('/events/:id', async (req, res) => {
    const event = await one(db, `SELECT ${openColumns} FROM events e WHERE e.id=$1 AND ${publicWhere}`, [id(req.params.id)]);
    assert(event, 404, 'This event could not be found.');
    res.json(event);
  });

  api.get('/events/:id/poster', async (req, res) => {
    const poster = await one(db, `SELECT e.poster_type, e.poster_data FROM events e
      WHERE e.id=$1 AND (${publicWhere} OR e.organizer_id=$2)`, [id(req.params.id), req.user?.id || null]);
    assert(poster?.poster_data, 404, 'Poster unavailable.');
    res.type(poster.poster_type).send(Buffer.from(poster.poster_data));
  });

  api.get('/organizer/events', requireRole('organizer'), async (req, res) => {
    res.json(await all(db, `SELECT ${openColumns}, e.receiving_account, e.account_key, e.payment_contact
      FROM events e WHERE organizer_id=$1 ORDER BY e.starts_at`, [req.user.id]));
  });

  const saveEvent = async (req, res) => {
    const body = req.body;
    const starts = date(body.starts_at, 'event date and time');
    const deadline = date(body.booking_deadline, 'booking deadline');
    const price = Number(body.price);
    const capacity = Number(body.capacity);
    assert(Number.isInteger(price) && price > 0 && price <= 1000000, 400, 'Enter a positive ticket price in whole rupees.');
    assert(Number.isInteger(capacity) && capacity > 0 && capacity <= 100000, 400, 'Enter a whole-number capacity from 1 to 100,000.');
    assert(categories.includes(body.category), 400, 'Choose an event category.');
    const values = [
      field(body.title, 'an event title'), field(body.society, 'the organizing society'), body.category,
      field(body.description, 'an event description', 5000), field(body.venue, 'the campus venue'),
      starts.toISOString(), deadline.toISOString(), price, capacity,
      field(body.receiving_account, 'receiving account instructions', 1000),
      field(body.account_key, 'a receiving account identifier').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''),
      field(body.payment_contact, 'a payment contact', 300),
    ];
    assert(values[10], 400, 'Enter the IBAN, account number, or wallet ID.');

    const eventId = req.params.id ? id(req.params.id) : randomUUID();
    const poster = req.file ? await uploadType(req.file, ['image/jpeg', 'image/png', 'image/webp'],
      'Upload a JPEG, PNG or WebP poster up to 5 MB.') : null;
    await db.transaction(async tx => {
      if (req.params.id) {
        const event = await organizerEvent(tx, eventId, req.user.id, true);
        assert(event.status !== 'cancelled', 409, 'Cancelled events cannot be edited.');
        validateSchedule(starts, deadline, event);
        assert(capacity >= await approvedCount(tx, eventId), 409, 'Capacity cannot be lower than the approved ticket count.');
        await tx.query(`UPDATE events SET title=$1,society=$2,category=$3,description=$4,venue=$5,starts_at=$6,booking_deadline=$7,
          price=$8,capacity=$9,receiving_account=$10,account_key=$11,payment_contact=$12 WHERE id=$13`, [...values, eventId]);
      } else {
        validateSchedule(starts, deadline);
        assert(poster, 400, 'Add a poster for this event.');
        await tx.query(`INSERT INTO events (title,society,category,description,venue,starts_at,booking_deadline,
          price,capacity,receiving_account,account_key,payment_contact,id,organizer_id)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [...values, eventId, req.user.id]);
      }
      if (poster) await tx.query('UPDATE events SET poster_type=$1, poster_data=$2 WHERE id=$3', [poster, req.file.buffer, eventId]);
    });
    res.status(req.params.id ? 200 : 201).json({ id: eventId });
  };

  api.post('/organizer/events', requireRole('organizer'), upload.single('poster'), saveEvent);
  api.put('/organizer/events/:id', requireRole('organizer'), upload.single('poster'), saveEvent);
  api.post('/organizer/events/:id/status', requireRole('organizer'), async (req, res) => {
    const status = req.body.status;
    await db.transaction(async tx => {
      const event = await organizerEvent(tx, req.params.id, req.user.id, true);
      if (status === 'published') {
        assert(event.status === 'draft', 409, 'Only a draft can be published.');
        validateSchedule(new Date(event.starts_at), new Date(event.booking_deadline));
        await tx.query("UPDATE events SET status='published',was_published=true WHERE id=$1", [event.id]);
      } else {
        assert(status === 'cancelled' && event.status !== 'cancelled', 409, 'This event cannot be cancelled.');
        await tx.query("UPDATE events SET status='cancelled' WHERE id=$1", [event.id]);
        await tx.query(`UPDATE tickets SET status='cancelled' WHERE status='active'
          AND booking_id IN (SELECT id FROM bookings WHERE event_id=$1)`, [event.id]);
      }
      await audit(tx, req.user.id, 'event_' + status, 'event', event.id);
    });
    res.sendStatus(204);
  });

  async function getRecords(user, eventId) {
    await organizerEvent(db, eventId, user.id);
    return one(db, `SELECT count(*) FILTER (WHERE b.status='approved')::int AS approved,
      count(*) FILTER (WHERE b.status='pending')::int AS pending,
      count(*) FILTER (WHERE b.status='rejected')::int AS rejected,
      coalesce(sum(b.amount) FILTER (WHERE b.status='approved'),0)::text AS approved_value,
      count(t.id) FILTER (WHERE t.status='used')::int AS admissions
      FROM bookings b LEFT JOIN tickets t ON b.id=t.booking_id WHERE b.event_id=$1`, [eventId]);
  }
  api.get('/organizer/events/:id/records', requireRole('organizer'), async (req, res) => {
    res.json(await getRecords(req.user, req.params.id));
  });
  api.get('/organizer/events/:id/records.csv', requireRole('organizer'), async (req, res) => {
    const record = await getRecords(req.user, req.params.id);
    res.attachment('ticketlii-event-records.csv').send(Object.keys(record).join(',') + '\r\n' + Object.values(record).join(',') + '\r\n');
  });
}
