import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, ClipboardList, Download, MapPin, Ticket, Upload } from 'lucide-react';
import { Back, Empty, ErrorBox, Loading, Notice, SectionTitle, Status, api, dateText, pkr, timeText, useData, useSession } from './shared';

function ReceiptInput() {
  const [file, setFile] = useState('');
  return <label className="upload-field">
    <Upload size={23} />
    <span><strong>{file || 'Choose a receipt file'}</strong><small>PDF, JPEG or PNG · Up to 5 MB</small></span>
    <input type="file" name="receipt" aria-label="Payment receipt" accept=".pdf,.jpeg,.jpg,.png,application/pdf,image/jpeg,image/png" required
      onChange={e => setFile(e.target.files?.[0]?.name || '')} />
  </label>;
}

export function BookingForm() {
  const { id } = useParams();
  const { user, demo } = useSession();
  const navigate = useNavigate();
  const form = useData('/events/' + id + '/booking-form');
  const event = useData('/events/' + id);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setSending(true);
    const data = new FormData(e.currentTarget);
    data.set('quote', form.data.quote);
    try {
      const booking = await api('/events/' + id + '/bookings', { method: 'POST', body: data });
      navigate('/my/bookings', { state: { submitted: true, soldOut: booking.sold_out_alert } });
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  return <div className="page shell narrow">
    <Back to={'/events/' + id}>Back to event</Back>
    <SectionTitle title="Request a ticket">{event.data?.title}</SectionTitle>
    <ErrorBox focus={!!error}>{form.error || event.error || error}</ErrorBox>
    {(form.loading || event.loading) && <Loading />}
    {form.data && event.data && <form className="panel stack form" onSubmit={submit}>
      {demo && <Notice>Demo booking. Skip the transfer and <a className="text-link" href="/demo/sample-receipt.png" download>download a sample receipt</a>.</Notice>}
      <div className="summary-heading"><h2>Payment details</h2><strong className="price">{pkr(form.data.price)}</strong></div>
      <div className="detail-box"><strong>Receiving account</strong><p className="preserve">{form.data.receiving_account}</p>
        <p className="preserve">Payment contact · {form.data.payment_contact}</p></div>
      <Notice>Payment does not reserve a ticket. You get a ticket only if the organizer approves your booking.</Notice>
      <label>Ticket holder<input value={user.name} readOnly /></label>
      <label>Payment reference<input name="payment_reference" required maxLength={150} placeholder={demo ? 'Try DEMO-1001' : 'Enter the bank or wallet transaction reference'} /></label>
      <p className="muted">Only you, this event’s organizer and an administrator can access your receipt. <Link className="text-link"
        to="/privacy" target="_blank" rel="noopener">Privacy notice <span className="sr-only">(opens in a new tab)</span></Link></p>
      <ReceiptInput />
      <button className="button primary" type="submit" disabled={sending}>{sending ? 'Submitting…' : 'Submit booking request'}<ArrowRight size={18} /></button>
    </form>}
  </div>;
}

export function MyBookings({ submission }) {
  const { data, error, loading } = useData('/my/bookings');
  return <div className="page shell">
    <SectionTitle title="My bookings">Track your receipt reviews and booking decisions.</SectionTitle>
    {submission?.submitted && <div className="notice success" role="status"><CheckCircle2 size={20} />
      <span><strong>Booking request submitted.</strong> {submission.soldOut ? 'The event sold out while your form was open. Contact the organizer about your payment.' : 'You’ll see the organizer’s decision here.'}</span></div>}
    <ErrorBox>{error}</ErrorBox>{loading && <Loading />}
    {data?.length === 0 && <Empty icon={ClipboardList} title="No bookings yet"
      action={<Link className="button primary small" to="/">Explore events <ArrowRight size={16} /></Link>}>Your booking requests will appear here.</Empty>}
    <div className="stack">
      {data?.map(booking => <article className="panel booking-row" key={booking.id}>
        <div>
          <div className="tag-row"><Status value={booking.status} />{booking.event_status === 'cancelled' && <Status value="Event cancelled" />}</div>
          <h2><Link to={'/events/' + booking.event_id}>{booking.title}</Link></h2>
          <p className="muted">{booking.society} · Requested {dateText(booking.created_at)}</p>
          {booking.status === 'pending' && <p>Pending review. This is not a ticket.</p>}
          {booking.status === 'pending' && booking.sold_out_alert && <p>The event sold out after you opened your booking form.</p>}
          {booking.status === 'rejected' && <p className="preserve"><strong>Reason</strong> · {booking.reject_reason}</p>}
          <p className="muted"><strong>Payment contact</strong> · {booking.payment_contact}</p>
          <details className="booking-payment">
            <summary>Payment details</summary>
            <p className="preserve">{booking.receiving_account}</p><p>Reference · {booking.payment_reference}</p>
          </details>
        </div>
        <div className="booking-actions">
          <strong className="price">{pkr(booking.amount)}</strong>
          {booking.has_receipt && <a className="button secondary small" href={'/api/receipts/' + booking.id}><Download size={16} /> Receipt</a>}
          {booking.status === 'approved' && <Link className="button primary small" to="/my/tickets">My tickets <ArrowRight size={16} /></Link>}
        </div>
      </article>)}
    </div>
  </div>;
}

export function MyTickets() {
  const { data, error, loading } = useData('/my/tickets');
  const { user } = useSession();
  return <div className="page shell">
    <SectionTitle title="My tickets">Show your QR ticket at the event entrance for a single admission.</SectionTitle>
    <ErrorBox>{error}</ErrorBox>{loading && <Loading />}
    {data?.length === 0 && <Empty title="No tickets yet"
      action={<Link className="button primary small" to="/my/bookings">Check my bookings <ArrowRight size={16} /></Link>}>
      Approved bookings will appear here as QR tickets.
    </Empty>}
    <div className="ticket-grid">{data?.map(ticket => <article className="digital-ticket" key={ticket.id}>
      <div className="ticket-heading"><span><Ticket size={17} /> {ticket.society}</span><Status value={ticket.status} />
        <h2>{ticket.title}</h2><p>{dateText(ticket.starts_at)} · {timeText(ticket.starts_at)} PKT</p>
        <p><MapPin size={16} />{ticket.venue}</p></div>
      <div className="ticket-code"><img src={'/api/my/tickets/' + ticket.id + '/qr'} alt={'Entry QR code for ' + ticket.title} />
        <strong>{user.name}</strong><span className="muted">Ticket holder</span></div>
    </article>)}</div>
  </div>;
}

export function Privacy() {
  return <div className="page shell narrow">
    <Back />
    <SectionTitle title="Privacy notice">How Ticketlii uses your information.</SectionTitle>
    <article className="panel prose">
      <h2>Sign-in and booking details</h2>
      <p>Ticketlii uses your Google account ID, name and email for sign-in and access. It records your booking, payment reference, receipt and ticket status. The organizer verifies transfers in the society’s own bank or wallet account.</p>
      <h2>Who can see a receipt</h2>
      <p>You, the event’s organizer and a Ticketlii administrator can access your receipt. Gate staff see the holder name, event and admission status when scanning a ticket.</p>
      <h2>Retention and access records</h2>
      <p>Administrators remove receipt files within 30 days after the event. Ticketlii retains booking and admission totals and an audit history of payment decisions, role changes, admissions and receipt removal, with the actor and time.</p>
      <h2>Questions about a payment</h2>
      <p>Use the organizer’s payment contact in My Bookings for a payment question, refund or dispute. Contact the project administrator to request receipt removal.</p>
    </article>
  </div>;
}
