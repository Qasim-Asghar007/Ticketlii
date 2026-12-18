import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowDown, ArrowRight, CalendarDays, ChevronDown, Clock3, MapPin, Search, Sparkles, Ticket, Users, X } from 'lucide-react';
import { Back, Empty, ErrorBox, Loading, Poster, Status, campusDay, dateText, eventState, pkr, timeText, useData, useDisclosure, useSession } from './shared';

function EventCard({ event }) {
  const date = new Date(event.starts_at);
  const [day, month] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short' }).format(date).split(' ');
  const state = eventState(event);
  return <article className="event-card">
    <Link className="event-card-link" to={'/events/' + event.id}>
      <div className="card-art">
        <Poster event={event} />
        <div className="date-chip"><strong>{day}</strong><span>{month}</span></div>
        {state !== 'Open' && <div className="card-state"><Status value={state} /></div>}
      </div>
      <div className="card-body">
        <div className="card-eyebrow"><span className={'category category-' + event.category.toLowerCase().split(' ')[0]}>{event.category}</span></div>
        <h3>{event.title}</h3>
        <p className="society">{event.society}</p>
        <div className="card-meta"><span><Clock3 size={15} />{timeText(event.starts_at)}</span><span><MapPin size={15} />{event.venue}</span></div>
      </div>
      <div className="card-bottom"><strong>{pkr(event.price)}</strong><span>View event <ArrowRight size={16} /></span></div>
    </Link>
  </article>;
}

export function Discovery() {
  const { data: events, error, loading } = useData('/events');
  const session = useSession();
  const [query, setQuery] = useState('');
  const [society, setSociety] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const dates = useDisclosure();
  const societies = useMemo(() => [...new Set((events || []).map(e => e.society))].sort(), [events]);
  const filtered = (events || []).filter(event => {
    const keyword = query.trim().toLowerCase();
    const day = campusDay(event.starts_at);
    return [event.title, event.venue].some(value => value.toLowerCase().includes(keyword))
      && (!society || event.society === society) && (!start || day >= start) && (!end || day <= end);
  });
  const active = query || society || start || end;
  function clear() { setQuery(''); setSociety(''); setStart(''); setEnd(''); }

  return <div className="shell discovery">
    <section className="hero">
      <div className="hero-content">
        <div className="hero-kicker"><Sparkles size={16} /> GIKI SOCIETY EVENTS</div>
        <h1>Find your next <br /><em>campus event.</em></h1>
        <p>Explore what GIK Institute societies have planned and book your spot on campus.</p>
        <a className="button hero-button" href="#events" onClick={e => {
          e.preventDefault();
          const catalogue = document.getElementById('events');
          catalogue?.focus({ preventScroll: true });
          catalogue?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        }}>Explore events <ArrowDown size={17} /></a>
      </div>
      <div className="hero-location"><MapPin size={15} /> GIK Institute, Topi</div>
    </section>
    <section className="catalogue" id="events" tabIndex={-1} aria-labelledby="events-title">
      <div className="catalogue-heading"><h2 id="events-title">Explore events</h2>
        {events && <span className="results" aria-live="polite">{filtered.length} {filtered.length === 1 ? 'event' : 'events'}{session.demo ? ' · Demo listings' : ''}</span>}
      </div>
      <div className="filters">
        <label className="search-field"><Search size={19} /><span className="sr-only">Search events or venues</span>
          <input type="search" placeholder="Search events or venues" value={query} onChange={e => setQuery(e.target.value)} /></label>
        <label className="select-field"><Users size={18} />
          <select aria-label="Society" value={society} onChange={e => setSociety(e.target.value)}>
            <option value="">All societies</option>{societies.map(name => <option key={name}>{name}</option>)}
          </select><ChevronDown size={16} className="select-chevron" /></label>
        <div className="date-filter" ref={dates.group} onKeyDown={dates.onKeyDown}>
          <button ref={dates.control} className={'button filter-button' + (start || end ? ' selected' : '')}
            aria-expanded={dates.open} aria-controls={dates.open ? 'date-range' : undefined} onClick={dates.toggle}>
            <CalendarDays size={18} />{start || end ? 'Dates selected' : 'Any date'}<ChevronDown size={16} />
          </button>
          {dates.open && <div className="date-popover" id="date-range">
            <label>From<input type="date" aria-label="From date" value={start} max={end || undefined} onChange={e => setStart(e.target.value)} /></label>
            <label>To<input type="date" aria-label="To date" value={end} min={start || undefined} onChange={e => setEnd(e.target.value)} /></label>
            {start && end && start > end && <ErrorBox>Choose an end date on or after the start date.</ErrorBox>}
            <button className="button primary small" onClick={() => dates.close(true)}>Done</button>
          </div>}
        </div>
        {active && <button className="button subtle filter-clear" onClick={clear}><X size={17} /> Clear</button>}
      </div>
      <ErrorBox>{error}</ErrorBox>
      {loading && <Loading />}
      {events && (filtered.length ? <div className="event-grid">{filtered.map(event => <EventCard event={event} key={event.id} />)}</div>
        : <Empty icon={Search} title={active ? 'No matching events' : 'No events have been published yet'}
          action={active && <button className="button secondary small" onClick={clear}>Clear filters</button>}>
          {active && 'Try a different keyword, society or date range.'}
        </Empty>)}
    </section>
    <section className="booking-guide">
      <span className="guide-icon"><Ticket size={23} /></span>
      <div><h2>How tickets work</h2><p>Pay the society directly and upload your receipt. Once the organizer approves it, your QR ticket appears in My Tickets.</p></div>
      <Link className="text-link" to="/my/tickets">My tickets <ArrowRight size={16} /></Link>
    </section>
  </div>;
}

export function EventDetail() {
  const { id } = useParams();
  const { data: event, error, loading } = useData('/events/' + id);
  const { user, demo } = useSession();
  if (loading) return <Loading />;
  if (error || !event) return <div className="page shell"><Back /><ErrorBox>{error || 'Event unavailable.'}</ErrorBox></div>;
  const state = eventState(event);
  return <div className="page shell">
    <Back />
    <div className="detail-layout">
      <div>
        <div className="detail-art"><Poster event={event} /></div>
        <div className="detail-copy">
          <div className="tag-row"><span className="category">{event.category}</span>{demo && <Status value="Demo listing" />}</div>
          <h1>{event.title}</h1><p className="lead">Hosted by {event.society}</p>
          <h2>About the event</h2><p className="preserve">{event.description}</p>
        </div>
      </div>
      <aside className="panel event-summary">
        <div className="summary-heading"><h2>Event details</h2><Status value={state} /></div>
        <dl className="facts">
          <div><dt><CalendarDays />When</dt><dd>{dateText(event.starts_at)} · {timeText(event.starts_at)} PKT</dd></div>
          <div><dt><MapPin />Where</dt><dd>{event.venue}, GIK Institute</dd></div>
          <div><dt><Clock3 />Booking deadline</dt><dd>{dateText(event.booking_deadline)} · {timeText(event.booking_deadline)} PKT</dd></div>
          <div><dt><Ticket />Availability</dt><dd>{state === 'Cancelled' ? 'Event cancelled' : event.available + ' tickets left'}</dd></div>
        </dl>
        <div className="price-line"><span>Per ticket</span><strong>{pkr(event.price)}</strong></div>
        {state === 'Open' && (!user || user.role === 'attendee') && <Link className="button primary wide" to={'/events/' + id + '/book'}>
          Book ticket <ArrowRight size={18} /></Link>}
        {state === 'Open' && user && user.role !== 'attendee' && <p className="muted">Sign in as an attendee to book tickets.</p>}
      </aside>
    </div>
  </div>;
}
