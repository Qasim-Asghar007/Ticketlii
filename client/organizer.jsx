import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, BarChart3, Download, Eye, Pencil, Plus, ReceiptText } from 'lucide-react';
import { Back, Empty, ErrorBox, Loading, Notice, Poster, SectionTitle, Status, Success, api, calendarInput, categories, dateText, pkr, useData } from './shared';

export function Organizer() {
  const { data, error, loading } = useData('/organizer/events');
  const { state } = useLocation();
  return <div className="page shell">
    <SectionTitle title="Organizer dashboard" action={<Link className="button primary" to="/organizer/new"><Plus size={19} /> New event</Link>}>
      Manage your society events, payment requests and admissions.
    </SectionTitle>
    <Success>{state?.message}</Success>
    <ErrorBox>{error}</ErrorBox>{loading && <Loading />}
    {data?.length === 0 && <Empty title="Create your first event">Your drafts and published events will appear here.</Empty>}
    <div className="stack">{data?.map(event => <article key={event.id} className="panel event-desk">
      <div className="event-desk-picture"><Poster event={event} /></div>
      <div className="event-desk-info"><div className="tag-row"><Status value={event.status} /></div>
        <h2>{event.title}</h2><p className="muted">{event.society} · {dateText(event.starts_at)}</p>
        <p>{event.capacity - event.available} of {event.capacity} tickets approved</p>
      </div>
      <div className="action-row event-desk-actions">
        {event.status !== 'cancelled' && <Link className="button secondary small" to={'/organizer/' + event.id + '/edit'}><Pencil size={16} /> Edit</Link>}
        {event.status === 'published' && <Link className="button secondary small" to={'/events/' + event.id}><Eye size={16} /> View</Link>}
        <Link className="button secondary small" to={'/organizer/' + event.id + '/records'}><BarChart3 size={16} /> Records</Link>
        <Link className="button primary small" to={'/organizer/' + event.id + '/review'}>Review payments <ArrowRight size={16} /></Link>
      </div>
    </article>)}</div>
  </div>;
}

export function EventEditor() {
  const params = useParams();
  const events = useData(params.id ? '/organizer/events' : null);
  const event = events.data?.find(item => params.id === item.id);
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [scheduleError, setScheduleError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [filename, setFilename] = useState('');
  const [dirty, setDirty] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const form = e.currentTarget;
    setError('');
    setScheduleError(null);
    if (!data.get('poster').size) data.delete('poster');
    const start = new Date(data.get('starts_at') + ':00+05:00');
    const deadline = new Date(data.get('booking_deadline') + ':00+05:00');
    const now = Date.now();
    let issue;
    if (start.getTime() <= now && calendarInput(event?.starts_at) !== data.get('starts_at')) {
      issue = { field: 'starts_at', message: 'Choose an event date and time in the future.' };
    } else if (deadline.getTime() <= now && calendarInput(event?.booking_deadline) !== data.get('booking_deadline')) {
      issue = { field: 'booking_deadline', message: 'Choose a booking deadline in the future.' };
    } else if (deadline > start) {
      issue = { field: 'booking_deadline', message: 'Choose a deadline at or before the event starts.' };
    }
    if (issue) {
      setScheduleError(issue);
      form.elements.namedItem(issue.field)?.focus();
      return;
    }
    data.set('starts_at', start.toISOString());
    data.set('booking_deadline', deadline.toISOString());
    setBusy(true);
    try {
      await api('/organizer/events' + (event ? '/' + event.id : ''), { method: event ? 'PUT' : 'POST', body: data });
      navigate('/organizer', { state: { message: event ? 'Event changes saved.' : 'Draft saved. Publish it when you’re ready.' } });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(status) {
    if (status === 'cancelled' && !confirm('Cancel this event? Active tickets will be invalidated.')) return;
    setBusy(true);
    setError('');
    try {
      await api('/organizer/events/' + event.id + '/status', { method: 'POST', body: { status } });
      navigate('/organizer', { state: { message: status === 'published' ? 'Event published and visible in Explore.' : 'Event cancelled. Its active tickets can no longer be used.' } });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="page shell narrow">
    <Back to="/organizer">Organizer dashboard</Back>
    <SectionTitle title={params.id ? 'Edit event' : 'New society event'}>{event?.title || 'Create an event hosted by a GIK Institute society.'}</SectionTitle>
    <ErrorBox focus={!!error}>{events.error || error}</ErrorBox>{events.loading && <Loading />}
    {params.id && events.data && !event && <ErrorBox>Event unavailable.</ErrorBox>}
    {(!params.id || event) && <div className="stack">
      <form className="panel stack form" onSubmit={submit} onChange={() => setDirty(true)}>
        <label>Event title<input name="title" defaultValue={event?.title} required maxLength={150} /></label>
        <div className="form-grid">
          <label>Society<input name="society" defaultValue={event?.society} required maxLength={150} /></label>
          <label>Category<select aria-label="Category" name="category" defaultValue={event?.category || ''} required>
            <option value="" disabled>Choose a category</option>{categories.map(category => <option key={category}>{category}</option>)}</select></label>
        </div>
        <label>Description<textarea name="description" defaultValue={event?.description} rows={5} required maxLength={5000} /></label>
        <label>Poster <span className="muted">(JPEG, PNG or WebP, up to 5 MB)</span>
          <input type="file" name="poster" accept="image/jpeg,image/png,image/webp" required={!event}
            onChange={e => setFilename(e.target.files?.[0]?.name || '')} />
          {event?.poster && !filename && <span className="muted">The existing poster will be used.</span>}
        </label>
        <label>Campus venue<input name="venue" defaultValue={event?.venue} required maxLength={150} /></label>
        <div className="form-grid">
          {[
            ['starts_at', 'Event date and time (PKT)'],
            ['booking_deadline', 'Booking deadline (PKT)'],
          ].map(([name, label]) => {
            const invalid = scheduleError?.field === name;
            return <div className="date-field" key={name}><label htmlFor={name}>{label}</label>
              <input id={name} type="datetime-local" name={name} defaultValue={calendarInput(event?.[name])} required
                aria-invalid={invalid || undefined} aria-describedby={invalid ? name + '-error' : undefined}
                onChange={() => setScheduleError(null)} />
              {invalid && <span className="field-error" id={name + '-error'} role="alert">{scheduleError.message}</span>}
            </div>;
          })}
          <label>Ticket price (PKR)<input type="number" min="1" max="1000000" name="price" defaultValue={event?.price} required /></label>
          <label>Capacity<input type="number" min="1" max="100000" name="capacity" defaultValue={event?.capacity} required /></label>
        </div>
        <label>Receiving account instructions<textarea name="receiving_account" defaultValue={event?.receiving_account} rows={3} required maxLength={1000}
          placeholder="Bank or wallet, account title and transfer details" /></label>
        <label>Receiving account identifier<input name="account_key" defaultValue={event?.account_key} required maxLength={150}
          placeholder="IBAN, account number or wallet ID" /></label>
        <label>Payment contact<input name="payment_contact" defaultValue={event?.payment_contact} required maxLength={300}
          placeholder="Society email address or phone number" /></label>
        <button className="button primary" disabled={busy}>{busy ? 'Saving…' : event ? 'Save changes' : 'Save draft'}</button>
      </form>
      {event && <div className="panel stack">
        <div className="summary-heading"><h2>Publication</h2><Status value={event.status} /></div>
        {event.status === 'draft' && dirty && <p className="muted">Save your changes before publishing.</p>}
        <div className="action-row">
          {event.status === 'draft' && <button className="button primary" disabled={busy || dirty} onClick={() => changeStatus('published')}>Publish event</button>}
          {event.status !== 'cancelled' && <button className="button danger" disabled={busy} onClick={() => changeStatus('cancelled')}>Cancel event</button>}
        </div>
      </div>}
    </div>}
  </div>;
}

function ReviewCard({ booking, onReviewed }) {
  const [verified, setVerified] = useState(false);
  const [reason, setReason] = useState('');
  const [reject, setReject] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function review(decision) {
    setBusy(true);
    setError('');
    try {
      await api('/organizer/bookings/' + booking.id + '/review', { method: 'POST', body: { decision, reason, verified } });
      onReviewed(decision === 'approved' ? 'Payment approved and the ticket was issued.' : 'Request rejected. The attendee can see your reason.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return <article className="panel stack">
    <div className="summary-heading"><h2>{booking.name}</h2><strong className="price">{pkr(booking.amount)}</strong></div>
    <p className="muted">Requested {dateText(booking.created_at)}</p>
    <div className="detail-box"><p><strong>Reference</strong> · {booking.payment_reference}</p>
      <p className="preserve"><strong>Receiving account</strong> · {booking.receiving_account}</p></div>
    {booking.sold_out_alert && <Notice>The event sold out before this request was submitted.</Notice>}
    <ErrorBox focus>{error}</ErrorBox>
    {booking.has_receipt && <a className="button secondary small" href={'/api/receipts/' + booking.id + '?view=1'}
      target="_blank" rel="noopener"><Eye size={16} /> Open receipt</a>}
    <label className="checkbox"><input type="checkbox" checked={verified} onChange={e => setVerified(e.target.checked)} />I found this payment in the society’s receiving account.</label>
    <div className="action-row">
      <button className="button primary" disabled={busy || !verified} onClick={() => review('approved')}>Approve and issue ticket</button>
      <button className="button danger" disabled={busy} onClick={() => setReject(!reject)}>{reject ? 'Hide rejection form' : 'Reject request'}</button>
    </div>
    {reject && <form className="stack form" onSubmit={e => { e.preventDefault(); review('rejected'); }}>
      <label>Reason shown to the attendee<textarea required maxLength={700} value={reason} onChange={e => setReason(e.target.value)} /></label>
      <button className="button danger" disabled={busy || !reason.trim()}>Confirm rejection</button>
    </form>}
  </article>;
}

export function ReviewQueue() {
  const { id } = useParams();
  const { data, error, loading, refresh } = useData('/organizer/events/' + id + '/queue');
  const { data: events } = useData('/organizer/events');
  const [feedback, setFeedback] = useState('');
  return <div className="page shell narrow">
    <Back to="/organizer">Organizer dashboard</Back>
    <SectionTitle title="Payment review">{events?.find(event => event.id === id)?.title}</SectionTitle>
    <Success>{feedback}</Success>
    <ErrorBox>{error}</ErrorBox>{loading && <Loading />}
    {data?.length === 0 && <Empty icon={ReceiptText} title="No pending requests">New booking requests appear here oldest first.</Empty>}
    {!!data?.length && <div className="stack">
      <Notice>Find the payment in the receiving account before approving. A receipt alone is not enough to confirm payment.</Notice>
      {data.map(booking => <ReviewCard key={booking.id} booking={booking}
        onReviewed={message => { setFeedback(message); refresh(); }} />)}
    </div>}
  </div>;
}

export function Records() {
  const { id } = useParams();
  const { data, error, loading } = useData('/organizer/events/' + id + '/records');
  const { data: events } = useData('/organizer/events');
  return <div className="page shell">
    <Back to="/organizer">Organizer dashboard</Back>
    <SectionTitle title="Event records" action={data && <a className="button secondary" href={'/api/organizer/events/' + id + '/records.csv'}><Download size={17} /> Download CSV</a>}>
      {events?.find(event => event.id === id)?.title}
    </SectionTitle>
    <ErrorBox>{error}</ErrorBox>{loading && <Loading />}
    {data && <div className="metrics">
      {[
        ['Approved bookings', data.approved], ['Pending requests', data.pending], ['Rejected requests', data.rejected],
        ['Recorded approved value', pkr(data.approved_value)], ['Successful admissions', data.admissions],
      ].map(([label, value]) => <article className="panel metric" key={label}><span>{label}</span><strong>{value}</strong></article>)}
    </div>}
  </div>;
}
