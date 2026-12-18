import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Route, Routes, matchPath, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ClipboardList, Compass, LogIn, LogOut, ScanLine, Settings, Ticket, UserRound, Workflow } from 'lucide-react';
import '@fontsource-variable/manrope';
import '@fontsource-variable/space-grotesk';
import './style.css';
import { Admin } from './admin';
import { BookingForm, MyBookings, MyTickets, Privacy } from './attendee';
import { Discovery, EventDetail } from './discovery';
import { EventEditor, Organizer, Records, ReviewQueue } from './organizer';
import { Back, Empty, ErrorBox, Loading, Protected, SectionTitle, Session, api, roles, useDisclosure, useSession } from './shared';

const homeForRole = { attendee: '/', organizer: '/organizer', gate: '/gate', admin: '/admin' };
const GateScanner = lazy(() => import('./gate'));
const pageTitles = {
  '/': 'GIKI Society Events',
  '/events/:id': 'Event details',
  '/events/:id/book': 'Request a ticket',
  '/my/bookings': 'My bookings',
  '/my/tickets': 'My tickets',
  '/sign-in': 'Sign in',
  '/organizer': 'Organizer dashboard',
  '/organizer/new': 'New society event',
  '/organizer/:id/edit': 'Edit event',
  '/organizer/:id/review': 'Payment review',
  '/organizer/:id/records': 'Event records',
  '/gate': 'Gate scanner',
  '/admin': 'Administration',
  '/privacy': 'Privacy notice',
};

function Logo() {
  return <Link className="logo" to="/" aria-label="Ticketlii home">
    <span className="logo-mark"><Ticket size={24} strokeWidth={2.2} /></span><span>ticketlii<span className="logo-dot">.</span></span>
  </Link>;
}

function Header() {
  const session = useSession();
  const navigate = useNavigate();
  const profile = useDisclosure();
  const [logoutError, setLogoutError] = useState('');
  const role = session.user?.role;
  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' });
      session.setUser(null);
      profile.close();
      setLogoutError('');
      navigate('/');
    } catch (error) { setLogoutError(error.message); }
  }
  return <header className="site-header">
    <div className="shell header-row">
      <Logo />
      <nav className="main-nav" aria-label="Main navigation">
        <NavLink to="/" end><Compass size={17} /> Explore</NavLink>
        {(!role || role === 'attendee') && <><NavLink to="/my/bookings"><ClipboardList size={17} /> My bookings</NavLink>
          <NavLink to="/my/tickets"><Ticket size={17} /> My tickets</NavLink></>}
        {role === 'organizer' && <NavLink to="/organizer"><Workflow size={17} /> Organizer</NavLink>}
        {role === 'gate' && <NavLink to="/gate"><ScanLine size={17} /> Gate scanner</NavLink>}
        {role === 'admin' && <NavLink to="/admin"><Settings size={17} /> Administration</NavLink>}
      </nav>
      <div className="account-wrap" ref={profile.group} onKeyDown={profile.onKeyDown}>
        {session.user ? <>
          <button ref={profile.control} className="button secondary account-button"
            aria-label={'Account menu for ' + session.user.name} aria-expanded={profile.open}
            aria-controls={profile.open ? 'account-menu' : undefined} onClick={profile.toggle}>
            <UserRound size={17} /> {session.user.name.split(' ')[0]}</button>
          {profile.open && <div className="account-menu" id="account-menu">
            <strong>{session.user.name}</strong><small>{roles[role]}</small>
            {session.demo && <Link className="button subtle small" to="/sign-in" onClick={() => profile.close()}>Switch demo account</Link>}
            <button className="button subtle small" onClick={logout}><LogOut size={16} /> Sign out</button>
            <ErrorBox>{logoutError}</ErrorBox>
          </div>}
        </> : <Link className="button signin-button" to="/sign-in"><LogIn size={17} /> Sign in</Link>}
      </div>
    </div>
  </header>;
}

function Footer() {
  return <footer className="site-footer"><div className="shell footer-row">
    <Logo /><p>Independent student project for GIK Institute society events.</p>
    <Link to="/privacy">Privacy notice <ArrowRight size={15} /></Link>
  </div></footer>;
}

function SignIn() {
  const session = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [pending, setPending] = useState('');
  const [error, setError] = useState(params.has('error') ? 'Google sign-in did not complete. Try again.' : '');
  const next = params.get('next');
  const target = next?.startsWith('/') && !next.startsWith('//') && !next.includes('\\') ? next : '/';
  async function useDemo(role) {
    setError('');
    setPending(role);
    try {
      const user = await api('/auth/demo', { method: 'POST', body: { role } });
      session.setUser(user);
      navigate(user.role === 'attendee' ? target : homeForRole[user.role], { replace: true });
    } catch (err) { setError(err.message); }
    finally { setPending(''); }
  }
  return <div className="page shell sign-in-page">
    <Back />
    <div className="panel signin-panel">
      <span className="signin-icon"><Ticket size={28} /></span>
      <SectionTitle title={session.demo ? 'Try Ticketlii' : 'Sign in to Ticketlii'}>
        {session.demo ? 'Choose a sample account to try the campus ticketing workflow.' : 'Use your Google account to request tickets and manage your bookings.'}
      </SectionTitle>
      <ErrorBox>{error || session.error}</ErrorBox>
      {session.loading && <Loading />}
      {session.googleEnabled && <a className="button primary wide" href={'/api/auth/google?' + new URLSearchParams({ next: target })}><LogIn size={18} /> Sign in with Google</a>}
      {session.demo && <div className="demo-roles">
        {Object.entries(roles).map(([key, label]) => <button className={'button ' + (key === 'attendee' ? 'primary' : 'secondary')}
          key={key} onClick={() => useDemo(key)} disabled={!!pending}>{pending === key ? 'Signing in…' : label}<ArrowRight size={17} /></button>)}
      </div>}
      <Link className="text-link" to="/privacy">Privacy notice</Link>
    </div>
  </div>;
}

function BookingRoute() {
  const location = useLocation();
  return <MyBookings submission={location.state} />;
}

function App() {
  const [session, setSession] = useState({ user: null, demo: false, googleEnabled: false, loading: true, error: '' });
  const location = useLocation();
  const main = useRef(null);
  const previousPage = useRef(location.pathname);
  useEffect(() => {
    const controller = new AbortController();
    api('/session', { signal: controller.signal })
      .then(result => setSession({ ...result, loading: false, error: '' }))
      .catch(error => {
        if (!controller.signal.aborted) setSession(previous => ({ ...previous, loading: false, error: error.message }));
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const path = location.pathname;
    const route = Object.keys(pageTitles).find(pattern => matchPath(pattern, path));
    document.title = (pageTitles[route] || 'Page unavailable') + ' | Ticketlii';
    if (previousPage.current !== path) {
      window.scrollTo(0, 0);
      main.current?.focus({ preventScroll: true });
      previousPage.current = path;
    }
  }, [location.pathname]);
  const setUser = user => setSession(previous => ({ ...previous, user }));
  return <Session.Provider value={{ ...session, setUser }}>
    <a className="skip-link" href="#main">Skip to content</a>
    <Header />
    <main id="main" ref={main} tabIndex={-1}>
      <Routes>
        <Route path="/" element={<Discovery />} />
        <Route path="/events/:id" element={<EventDetail />} />
        <Route path="/events/:id/book" element={<Protected role="attendee"><BookingForm /></Protected>} />
        <Route path="/my/bookings" element={<Protected role="attendee"><BookingRoute /></Protected>} />
        <Route path="/my/tickets" element={<Protected role="attendee"><MyTickets /></Protected>} />
        <Route path="/sign-in" element={<SignIn />} />
        <Route path="/organizer" element={<Protected role="organizer"><Organizer /></Protected>} />
        <Route path="/organizer/new" element={<Protected role="organizer"><EventEditor /></Protected>} />
        <Route path="/organizer/:id/edit" element={<Protected role="organizer"><EventEditor /></Protected>} />
        <Route path="/organizer/:id/review" element={<Protected role="organizer"><ReviewQueue /></Protected>} />
        <Route path="/organizer/:id/records" element={<Protected role="organizer"><Records /></Protected>} />
        <Route path="/gate" element={<Protected role="gate"><Suspense fallback={<Loading />}><GateScanner key={session.user?.id} /></Suspense></Protected>} />
        <Route path="/admin" element={<Protected role="admin"><Admin /></Protected>} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="*" element={<div className="page shell"><Empty title="Page unavailable"
          action={<Link className="button primary small" to="/">Explore events</Link>} /></div>} />
      </Routes>
    </main>
    <Footer />
  </Session.Provider>;
}

createRoot(document.getElementById('root')).render(<BrowserRouter><App /></BrowserRouter>);
