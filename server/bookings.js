import { createHash, randomUUID } from 'node:crypto';
import QRCode from 'qrcode';
import { all, audit, one } from './database.js';
import { approvedCount, findEvent } from './events.js';
import { assert, denied, field, id, requireRole, seal, unseal, upload, uploadType } from './http.js';

function bookingOpen(event) {
  assert(event.status === 'published' && new Date(event.booking_deadline).getTime() > Date.now(), 409, 'Bookings are closed for this event.');
}

function paymentTerms(event) {
  const terms = [event.price, event.account_key, event.receiving_account];
  return createHash('sha256').update(JSON.stringify(terms)).digest('base64url');
}

export function addBookings(api, db, config) {
  api.get('/events/:id/booking-form', requireRole('attendee'), async (req, res) => {
    const event = await findEvent(db, req.params.id);
    bookingOpen(event);
    assert(event.capacity > await approvedCount(db, event.id), 409, 'This event is sold out.');
    const quote = {
      event: event.id, user: req.user.id, booking: randomUUID(), expires: new Date(event.booking_deadline).getTime(),
      terms: paymentTerms(event),
    };
    res.json({
      quote: seal(config.key, 'booking-form', quote), price: event.price,
      receiving_account: event.receiving_account, payment_contact: event.payment_contact,
    });
  });

  api.post('/events/:id/bookings', requireRole('attendee'), upload.single('receipt'), async (req, res) => {
    const reference = field(req.body.payment_reference, 'a payment reference');
    const referenceKey = reference.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
    const type = await uploadType(req.file, ['application/pdf', 'image/jpeg', 'image/png'],
      'Attach a PDF, JPEG or PNG receipt up to 5 MB.');
    const quote = unseal(config.key, 'booking-form', req.body.quote);
    assert(quote?.user === req.user.id && quote.event === req.params.id, 409, 'Open the booking form again to submit a request.');

    const result = await db.transaction(async tx => {
      const event = await findEvent(tx, req.params.id, true);
      const existing = await one(tx, 'SELECT id, sold_out_alert FROM bookings WHERE id=$1 AND user_id=$2', [quote.booking, req.user.id]);
      if (existing) return existing;
      bookingOpen(event);
      assert(quote.expires > Date.now(), 409, 'This booking form has expired.');
      assert(quote.terms === paymentTerms(event), 409,
        'The ticket price or receiving account changed. If you already paid, contact the organizer before paying again. Otherwise, reopen the booking form.');
      const soldOut = event.capacity <= await approvedCount(tx, event.id);
      const booking = await one(tx, `INSERT INTO bookings (id,user_id,event_id,payment_reference,reference_key,amount,
        receiving_account,account_key,sold_out_alert) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,sold_out_alert`,
      [quote.booking, req.user.id, event.id, reference, referenceKey, event.price, event.receiving_account, event.account_key, soldOut]);
      await tx.query('INSERT INTO receipts (booking_id,file_type,size_bytes,file_data) VALUES ($1,$2,$3,$4)',
        [booking.id, type, req.file.size, req.file.buffer]);
      return booking;
    });
    res.status(201).json(result);
  });

  api.get('/my/bookings', requireRole('attendee'), async (req, res) => {
    res.json(await all(db, `SELECT b.id,b.amount,b.payment_reference,b.receiving_account,b.status,b.reject_reason,
      b.created_at,b.sold_out_alert,e.id AS event_id,e.title,e.society,e.payment_contact,e.status AS event_status,
      (r.removed_at IS NULL AND r.booking_id IS NOT NULL) AS has_receipt
      FROM bookings b JOIN events e ON e.id=b.event_id LEFT JOIN receipts r ON r.booking_id=b.id
      WHERE b.user_id=$1 ORDER BY b.created_at DESC`, [req.user.id]));
  });

  api.get('/my/tickets', requireRole('attendee'), async (req, res) => {
    res.json(await all(db, `SELECT t.id,t.status,e.id AS event_id,e.title,e.society,e.starts_at,e.venue
      FROM tickets t JOIN bookings b ON t.booking_id=b.id JOIN events e ON b.event_id=e.id
      WHERE b.user_id=$1 ORDER BY e.starts_at DESC`, [req.user.id]));
  });

  api.get('/my/tickets/:id/qr', requireRole('attendee'), async (req, res) => {
    const ticket = await one(db, `SELECT t.id,b.event_id FROM tickets t JOIN bookings b ON t.booking_id=b.id
      WHERE t.id=$1 AND b.user_id=$2`, [id(req.params.id), req.user.id]);
    assert(ticket, 404, 'Ticket unavailable.');
    const token = seal(config.key, 'gate-ticket', { ticket: ticket.id, event: ticket.event_id });
    res.type('png').send(await QRCode.toBuffer(token, { width: 340, margin: 2, errorCorrectionLevel: 'M' }));
  });

  api.get('/receipts/:id', async (req, res) => {
    assert(req.user, 401, 'Sign in to continue.');
    const bookingId = id(req.params.id);
    const receipt = await one(db, `SELECT r.file_type,r.file_data FROM receipts r JOIN bookings b ON r.booking_id=b.id
      JOIN events e ON b.event_id=e.id WHERE b.id=$1 AND r.removed_at IS NULL AND
      ($2='admin' OR ($2='attendee' AND b.user_id=$3) OR ($2='organizer' AND e.organizer_id=$3))`, [bookingId, req.user.role, req.user.id]);
    assert(receipt?.file_data, 404, 'Receipt unavailable.');
    const extension = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }[receipt.file_type];
    const disposition = req.query.view === '1' ? 'inline' : 'attachment';
    res.set({
      'Content-Disposition': `${disposition}; filename="ticketlii-receipt.${extension}"`,
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    })
      .type(receipt.file_type).send(Buffer.from(receipt.file_data));
  });

  api.get('/organizer/events/:id/queue', requireRole('organizer'), async (req, res) => {
    const event = await findEvent(db, req.params.id);
    assert(event.organizer_id === req.user.id, 403, denied);
    res.json(await all(db, `SELECT b.id,b.payment_reference,b.amount,b.receiving_account,b.created_at,b.sold_out_alert,u.name,
      (r.booking_id IS NOT NULL AND r.removed_at IS NULL) AS has_receipt
      FROM bookings b JOIN users u ON b.user_id=u.id LEFT JOIN receipts r ON r.booking_id=b.id
      WHERE b.event_id=$1 AND b.status='pending' ORDER BY b.created_at`, [event.id]));
  });

  api.post('/organizer/bookings/:id/review', requireRole('organizer'), async (req, res) => {
    const bookingId = id(req.params.id);
    const decision = req.body.decision;
    assert(['approved', 'rejected'].includes(decision), 400, 'Choose to approve or reject this booking.');
    const reason = decision === 'rejected' ? field(req.body.reason, 'a rejection reason', 700) : null;
    try {
      await db.transaction(async tx => {
        const relation = await one(tx, 'SELECT event_id FROM bookings WHERE id=$1', [bookingId]);
        assert(relation, 404, 'Booking unavailable.');
        const event = await findEvent(tx, relation.event_id, true);
        assert(event.organizer_id === req.user.id, 403, denied);
        const booking = await one(tx, 'SELECT status FROM bookings WHERE id=$1 FOR UPDATE', [bookingId]);
        assert(booking.status === 'pending', 409, 'This request has already been reviewed.');
        if (decision === 'approved') {
          assert(req.body.verified === true, 400, 'Confirm the funds in the society’s receiving account.');
          assert(event.status === 'published', 409, 'This event is cancelled. Reject the request with an explanation.');
          assert(event.capacity > await approvedCount(tx, event.id), 409, 'This event is sold out. Reject the request with an explanation.');
        }
        await tx.query('UPDATE bookings SET status=$1,reject_reason=$2,reviewed_by=$3,reviewed_at=now() WHERE id=$4',
          [decision, reason, req.user.id, bookingId]);
        if (decision === 'approved') await tx.query('INSERT INTO tickets (id,booking_id) VALUES ($1,$2)', [randomUUID(), bookingId]);
        await audit(tx, req.user.id, 'payment_' + decision, 'booking', bookingId, reason ? { reason } : {});
      });
    } catch (error) {
      if (error.code === '23505' && error.constraint === 'unique_approved_reference') {
        assert(false, 409, 'This payment reference was already approved for the same receiving account.');
      }
      throw error;
    }
    res.sendStatus(204);
  });
}
