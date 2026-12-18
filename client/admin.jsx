import { useState } from 'react';
import { Download, ShieldCheck, Trash2 } from 'lucide-react';
import { Empty, ErrorBox, Loading, SectionTitle, Success, api, dateText, roles, timeText, useData } from './shared';

const actionNames = {
  payment_approved: 'Payment approved', payment_rejected: 'Payment rejected',
  role_changed: 'Role changed', admission: 'Admission recorded', receipt_removed: 'Receipt removed',
  gate_assigned: 'Gate access assigned', gate_unassigned: 'Gate access removed',
  event_published: 'Event published', event_cancelled: 'Event cancelled',
};

function UserAdmin() {
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const users = useData('/admin/users?' + new URLSearchParams({ email: query }));
  const events = useData('/admin/events');
  async function update(path, method, body, message) {
    setError('');
    setFeedback('');
    setBusy(true);
    try {
      await api(path, { method, body });
      users.refresh();
      setFeedback(message);
    }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  function changeRole(user, role) {
    if (user.role === 'gate' && user.assignments.length && !confirm('Change this role and remove this user’s gate assignments?')) return;
    update('/admin/users/' + user.id + '/role', 'PATCH', { role }, 'Role updated.');
  }
  return <div className="stack">
    <label className="filter-input">Find a user by email<input type="search" placeholder="Search by email" value={query} onChange={e => setQuery(e.target.value)} /></label>
    {busy && <p role="status">Saving access changes…</p>}
    <Success>{feedback}</Success>
    <ErrorBox focus={!!error}>{error || users.error || events.error}</ErrorBox>{users.loading && <Loading />}
    {users.data?.length === 0 && <Empty title="No users found">Try a different email address.</Empty>}
    {users.data?.map(user => <article className="panel stack" key={user.id}>
      <div className="summary-heading">
        <div><h2>{user.name}</h2><p className="muted">{user.email}</p></div>
        {user.role === 'admin' ? <span className="status neutral">Administrator</span>
          : <label className="inline-label">Role<select aria-label={'Role for ' + user.name} disabled={busy} value={user.role}
            onChange={e => changeRole(user, e.target.value)}>
            {['attendee', 'organizer', 'gate'].map(role => <option value={role} key={role}>{roles[role]}</option>)}
          </select></label>}
      </div>
      {user.role === 'gate' && <fieldset className="assignments"><legend>Assigned events</legend>
        {events.data?.length === 0 && <p className="muted">No events available.</p>}
        {events.data?.map(event => <label className="checkbox" key={event.id}>
          <input type="checkbox" disabled={busy} checked={user.assignments.includes(event.id)}
            onChange={e => update('/admin/users/' + user.id + '/assignments/' + event.id, 'PUT', { assigned: e.target.checked },
              e.target.checked ? 'Gate access assigned.' : 'Gate access removed.')} />
          {event.title} · {event.society}
        </label>)}
      </fieldset>}
    </article>)}
  </div>;
}

function ReceiptAdmin() {
  const items = useData('/admin/receipts');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  async function remove(eventId, bookingId) {
    if (!confirm(bookingId ? 'Permanently remove this receipt file?' : 'Permanently remove all receipt files for this event?')) return;
    setError('');
    setFeedback('');
    setBusy(true);
    try {
      const result = await api('/admin/events/' + eventId + '/receipts' + (bookingId ? '/' + bookingId : ''), { method: 'DELETE' });
      items.refresh();
      setFeedback(result.removed === 1 ? 'One receipt removed.' : result.removed + ' receipts removed.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return <div className="stack">
    <p className="muted">Remove receipt files within 30 days after an event. Booking and admission totals remain available.</p>
    {busy && <p role="status">Removing receipts…</p>}
    <Success>{feedback}</Success>
    <ErrorBox focus={!!error}>{items.error || error}</ErrorBox>{items.loading && <Loading />}
    {items.data?.length === 0 && <Empty title="No receipt files to remove">Past and cancelled events with retained receipts appear here.</Empty>}
    {items.data?.map(event => <article className="panel stack" key={event.id}>
      <div className="summary-heading"><div><h2>{event.title}</h2>
        <p className="muted">{event.receipt_ids.length} receipt files · {event.status === 'cancelled' ? 'Cancelled' : event.days_since + ' days since event'}</p></div>
        <button className="button danger small" disabled={busy} onClick={() => remove(event.id)}><Trash2 size={16} /> Remove all</button>
      </div>
      <div className="stack compact">{event.receipt_ids.map((booking, i) => <div className="summary-heading detail-box" key={booking}>
        <span>Receipt {i + 1}</span><div className="action-row">
          <a className="button secondary small" href={'/api/receipts/' + booking} aria-label={'Download receipt ' + (i + 1)}><Download size={16} /> Download</a>
          <button className="button danger small" disabled={busy} onClick={() => remove(event.id, booking)}>Remove</button>
        </div></div>)}</div>
    </article>)}
  </div>;
}

function AuditAdmin() {
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const params = new URLSearchParams();
  if (action) params.set('action', action);
  if (from) params.set('after', from + 'T00:00:00+05:00');
  if (to) params.set('before', to + 'T23:59:59.999+05:00');
  const { data, error, loading } = useData('/admin/audit?' + params);
  return <div className="stack">
    <div className="form-grid admin-filters">
      <label>Action<select aria-label="Action" value={action} onChange={e => setAction(e.target.value)}><option value="">All actions</option>
        {Object.entries(actionNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>From date<input type="date" max={to || undefined} value={from} onChange={e => setFrom(e.target.value)} /></label>
      <label>To date<input type="date" min={from || undefined} value={to} onChange={e => setTo(e.target.value)} /></label>
    </div>
    <ErrorBox>{error}</ErrorBox>{loading && <Loading />}
    {data?.length === 0 && <Empty icon={ShieldCheck} title="No matching audit entries" />}
    {data?.map(entry => <article className="panel compact audit-entry" key={entry.id}>
      <strong>{actionNames[entry.action] || entry.action}</strong>
      <span>{entry.name} · {dateText(entry.created_at)} · {timeText(entry.created_at)} PKT</span>
      <small className="muted">{entry.target_type} {entry.target_id}</small>
      {entry.details.reason && <p className="preserve">{entry.details.reason}</p>}
      {entry.action === 'role_changed' && <p>{roles[entry.details.from]} → {roles[entry.details.to]}</p>}
    </article>)}
  </div>;
}

export function Admin() {
  const [tab, setTab] = useState('users');
  return <div className="page shell">
    <SectionTitle title="Administration">Manage roles, receipt retention and the audit log.</SectionTitle>
    <nav className="tab-row" aria-label="Administration sections">
      {[['users', 'Users & roles'], ['receipts', 'Receipt retention'], ['audit', 'Audit log']].map(([key, label]) =>
        <button key={key} className={'button ' + (tab === key ? 'primary' : 'secondary')} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}
    </nav>
    {tab === 'users' && <UserAdmin />}{tab === 'receipts' && <ReceiptAdmin />}{tab === 'audit' && <AuditAdmin />}
  </div>;
}
