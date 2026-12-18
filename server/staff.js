import { all, audit, one } from './database.js';
import { assert, date, denied, id, isId, requireRole, unseal } from './http.js';

export function addStaff(api, db, config) {
  const gate = requireRole('gate');
  const admin = requireRole('admin');

  api.get('/gate/events', gate, async (req, res) => {
    res.json(await all(db, `SELECT e.id,e.title,e.society,e.starts_at,e.status FROM gate_assignments g
      JOIN events e ON g.event_id=e.id WHERE g.user_id=$1 ORDER BY e.starts_at`, [req.user.id]));
  });

  api.post('/gate/events/:id/scan', gate, async (req, res) => {
    const eventId = id(req.params.id);
    const attempt = id(req.body.attempt);
    const token = unseal(config.key, 'gate-ticket', req.body.credential);

    const result = await db.transaction(async tx => {
      const event = await one(tx, `SELECT e.status,e.title FROM events e JOIN gate_assignments g ON g.event_id=e.id
        WHERE e.id=$1 AND g.user_id=$2 FOR SHARE OF e,g`, [eventId, req.user.id]);
      assert(event, 403, denied);
      const deny = (reason, holder = null, status = 'denied') => ({ accepted: false, reason, holder, event: event.title, status });
      if (!isId(token?.ticket) || !isId(token?.event)) return deny('Invalid ticket credential.');
      if (token.event !== eventId) return deny('This ticket is for another event.');
      const ticket = await one(tx, `SELECT t.id,t.status,t.admission_attempt_id,t.scanned_by,u.name
        FROM tickets t JOIN bookings b ON t.booking_id=b.id JOIN users u ON b.user_id=u.id
        WHERE t.id=$1 AND b.event_id=$2 FOR UPDATE OF t`, [token.ticket, eventId]);
      if (!ticket) return deny('Ticket unavailable.');
      const accepted = { accepted: true, event: event.title, holder: ticket.name, status: 'used' };
      if (ticket.admission_attempt_id === attempt && ticket.scanned_by === req.user.id) return accepted;
      if (event.status !== 'published' || ticket.status === 'cancelled') return deny('Event or ticket cancelled.', ticket.name, 'cancelled');
      if (ticket.status === 'used') return deny('This ticket has already been used.', ticket.name, 'used');
      await tx.query("UPDATE tickets SET status='used', used_at=now(), scanned_by=$1, admission_attempt_id=$2 WHERE id=$3",
        [req.user.id, attempt, ticket.id]);
      await audit(tx, req.user.id, 'admission', 'ticket', ticket.id, { event: eventId, attempt });
      return accepted;
    });
    res.json(result);
  });

  api.get('/admin/users', admin, async (req, res) => {
    const query = typeof req.query.email === 'string' ? req.query.email.trim().slice(0, 250).toLowerCase() : '';
    res.json(await all(db, `SELECT u.id,u.name,u.email,u.role,
      ARRAY(SELECT event_id FROM gate_assignments WHERE user_id=u.id ORDER BY event_id) AS assignments
      FROM users u WHERE strpos(lower(u.email),$1)>0 OR $1='' ORDER BY u.email LIMIT 100`, [query]));
  });

  api.patch('/admin/users/:id/role', admin, async (req, res) => {
    const role = req.body.role;
    const userId = id(req.params.id);
    assert(['attendee', 'organizer', 'gate'].includes(role), 400, 'Choose an assignable role.');
    await db.transaction(async tx => {
      const user = await one(tx, 'SELECT id,role FROM users WHERE id=$1 FOR UPDATE', [userId]);
      assert(user && user.role !== 'admin', 403, denied);
      if (user.role === role) return;
      await tx.query('UPDATE users SET role=$1 WHERE id=$2', [role, userId]);
      if (user.role === 'gate') await tx.query('DELETE FROM gate_assignments WHERE user_id=$1', [userId]);
      await audit(tx, req.user.id, 'role_changed', 'user', userId, { from: user.role, to: role });
    });
    res.sendStatus(204);
  });

  api.put('/admin/users/:id/assignments/:eventId', admin, async (req, res) => {
    const userId = id(req.params.id);
    const eventId = id(req.params.eventId);
    const assigned = req.body.assigned;
    assert(typeof assigned === 'boolean', 400, 'Choose whether to assign this event.');
    await db.transaction(async tx => {
      const user = await one(tx, 'SELECT role FROM users WHERE id=$1 FOR UPDATE', [userId]);
      assert(user?.role === 'gate', 409, 'Assign events to gate staff accounts.');
      assert(await one(tx, 'SELECT id FROM events WHERE id=$1', [eventId]), 404, 'Event unavailable.');
      const changed = assigned
        ? await one(tx, 'INSERT INTO gate_assignments VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING event_id', [userId, eventId])
        : await one(tx, 'DELETE FROM gate_assignments WHERE user_id=$1 AND event_id=$2 RETURNING event_id', [userId, eventId]);
      if (changed) await audit(tx, req.user.id, assigned ? 'gate_assigned' : 'gate_unassigned', 'user', userId, { event: eventId });
    });
    res.sendStatus(204);
  });

  api.get('/admin/events', admin, async (_req, res) => {
    res.json(await all(db, 'SELECT id,title,society,starts_at,status FROM events ORDER BY starts_at DESC'));
  });

  api.get('/admin/receipts', admin, async (_req, res) => {
    res.json(await all(db, `SELECT e.id,e.title,e.starts_at,e.status,
      greatest(0,floor(extract(epoch from now()-e.starts_at)/86400))::int AS days_since,
      array_agg(r.booking_id ORDER BY r.uploaded_at) AS receipt_ids
      FROM events e JOIN bookings b ON e.id=b.event_id JOIN receipts r ON b.id=r.booking_id
      WHERE r.removed_at IS NULL AND (e.starts_at<=now() OR e.status='cancelled')
      GROUP BY e.id ORDER BY e.starts_at`));
  });

  const removeReceipts = async (req, res) => {
    const eventId = id(req.params.id);
    const bookingId = req.params.bookingId ? id(req.params.bookingId) : null;
    const count = await db.transaction(async tx => {
      assert(await one(tx, "SELECT id FROM events WHERE id=$1 AND (starts_at<=now() OR status='cancelled') FOR UPDATE", [eventId]),
        409, 'Receipt removal is available for past or cancelled events.');
      const removed = await all(tx, `UPDATE receipts r SET file_data=NULL,removed_at=now()
        FROM bookings b WHERE r.booking_id=b.id AND b.event_id=$1 AND r.removed_at IS NULL
        AND ($2::uuid IS NULL OR b.id=$2) RETURNING r.booking_id`, [eventId, bookingId]);
      for (const item of removed) await audit(tx, req.user.id, 'receipt_removed', 'booking', item.booking_id, { event: eventId });
      return removed.length;
    });
    res.json({ removed: count });
  };
  api.delete('/admin/events/:id/receipts', admin, removeReceipts);
  api.delete('/admin/events/:id/receipts/:bookingId', admin, removeReceipts);

  api.get('/admin/audit', admin, async (req, res) => {
    const action = typeof req.query.action === 'string' ? req.query.action.slice(0, 50) : null;
    const after = req.query.after ? date(req.query.after, 'start date').toISOString() : null;
    const before = req.query.before ? date(req.query.before, 'end date').toISOString() : null;
    const entries = await all(db, `SELECT a.id::text,a.action,a.target_type,a.target_id,a.details,a.created_at,u.name
      FROM audit_log a JOIN users u ON a.actor_id=u.id WHERE ($1::text IS NULL OR a.action=$1)
      AND ($2::timestamptz IS NULL OR a.created_at >= $2)
      AND ($3::timestamptz IS NULL OR a.created_at <= $3) ORDER BY a.created_at DESC LIMIT 250`, [action, after, before]);
    res.json(entries);
  });
}
