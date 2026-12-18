import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CalendarDays, CheckCircle2, Ticket } from 'lucide-react';

export const Session = createContext(null);
export const useSession = () => useContext(Session);
export const roles = { attendee: 'Attendee', organizer: 'Organizer', gate: 'Gate staff', admin: 'Administrator' };
export const categories = ['Music', 'Technology', 'Arts & Culture', 'Sports', 'Talks & Workshops', 'Community'];
const zone = 'Asia/Karachi';
export const dateText = value => new Intl.DateTimeFormat('en-PK', {
  timeZone: zone, day: 'numeric', month: 'short', year: 'numeric',
}).format(new Date(value));
export const timeText = value => new Intl.DateTimeFormat('en-PK', {
  timeZone: zone, hour: 'numeric', minute: '2-digit', hour12: true,
}).format(new Date(value)).toUpperCase();
export const pkr = amount => 'PKR ' + Number(amount).toLocaleString('en-PK');
const dayFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
export const campusDay = value => dayFormatter.format(new Date(value));
export function calendarInput(value) {
  if (!value) return '';
  return new Date(new Date(value).getTime() + 18000000).toISOString().slice(0, 16);
}

export function eventState(event) {
  if (event.status === 'cancelled') return 'Cancelled';
  if (event.status === 'draft') return 'Draft';
  if (event.available === 0) return 'Sold out';
  if (new Date(event.booking_deadline) <= new Date()) return 'Bookings closed';
  return 'Open';
}

export async function api(path, { method = 'GET', body, signal } = {}) {
  const data = body instanceof FormData;
  const response = await fetch('/api' + path, {
    method, signal, body: body && (data ? body : JSON.stringify(body)),
    headers: body && !data ? { 'Content-Type': 'application/json' } : undefined,
  });
  if (response.status === 204) return null;
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(result?.error || 'The request could not be completed.');
    error.status = response.status;
    throw error;
  }
  if (result === null) throw new Error('No response from Ticketlii.');
  return result;
}

export function useData(path) {
  const [result, setResult] = useState({ path: null, data: null, error: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api(path, { signal: controller.signal })
      .then(data => setResult({ path, data, error: null }))
      .catch(error => { if (!controller.signal.aborted) setResult({ path, data: null, error: error.message }); });
    return () => controller.abort();
  }, [path, version]);
  const value = path && result.path === path ? result : { data: null, error: null };
  return { ...value, loading: !!path && result.path !== path, refresh: () => setVersion(current => current + 1) };
}

export function ErrorBox({ children, focus = false }) {
  const message = useRef(null);
  useEffect(() => {
    if (focus && children) message.current?.focus();
  }, [focus, children]);
  return children ? <div ref={message} className="notice error" role="alert" tabIndex={focus ? -1 : undefined}>
    <AlertCircle size={19} /><span>{children}</span>
  </div> : null;
}

export function Notice({ children, urgent = false }) {
  return <div className="notice" role={urgent ? 'alert' : undefined}><AlertCircle size={18} /><span>{children}</span></div>;
}

export function Success({ children }) {
  return <div role="status">{children && <div className="notice success"><CheckCircle2 size={19} /><span>{children}</span></div>}</div>;
}

export function useDisclosure() {
  const [open, setOpen] = useState(false);
  const group = useRef(null);
  const control = useRef(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = e => {
      if (!group.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [open]);
  function close(returnFocus = false) {
    setOpen(false);
    if (returnFocus) control.current?.focus();
  }
  function onKeyDown(e) {
    if (open && e.key === 'Escape') { e.preventDefault(); close(true); }
  }
  return { open, control, group, onKeyDown, close, toggle: () => setOpen(current => !current) };
}

export function Loading() {
  return <div className="loading" role="status">Loading…</div>;
}

export function Empty({ icon: Icon = Ticket, title, children, action }) {
  return <section className="empty"><span className="empty-icon"><Icon size={24} /></span><h2>{title}</h2>
    {children && <p>{children}</p>}{action}</section>;
}

export function SectionTitle({ title, children, action }) {
  return <div className="section-title"><div><h1>{title}</h1>{children && <p>{children}</p>}</div>{action}</div>;
}

export function Status({ value }) {
  const tone = ['open', 'published', 'approved', 'active', 'accepted'].includes(value.toLowerCase()) ? 'good'
    : ['cancelled', 'rejected', 'sold out'].includes(value.toLowerCase()) ? 'bad'
      : value.toLowerCase() === 'pending' ? 'pending' : 'neutral';
  return <span className={'status ' + tone}><span />{value.charAt(0).toUpperCase() + value.slice(1)}</span>;
}

export function Back({ to = '/', children = 'All events' }) {
  return <Link className="back" to={to}><ArrowLeft size={17} />{children}</Link>;
}

export function Poster({ event, className = '' }) {
  return event.poster ? <img className={'poster ' + className} src={event.poster} alt="" />
    : <div aria-hidden="true" className={'poster poster-fallback ' + className}><CalendarDays size={48} /></div>;
}

export function Protected({ role, children }) {
  const session = useSession();
  const location = useLocation();
  if (session.loading) return <Loading />;
  if (session.error) return <div className="page shell"><ErrorBox>{session.error}</ErrorBox></div>;
  if (!session.user) return <Navigate replace to={'/sign-in?' + new URLSearchParams({ next: location.pathname + location.search })} />;
  if (session.user.role !== role) return <div className="page shell">
    <Empty title="This page is restricted">This area is available to {roles[role].toLowerCase()} accounts.</Empty>
  </div>;
  return children;
}
