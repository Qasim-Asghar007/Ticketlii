import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, CheckCircle2, CircleX, ScanLine, Upload } from 'lucide-react';
import { Empty, ErrorBox, Loading, Notice, SectionTitle, api, useData, useSession } from './shared';

function decode(canvas, image, width, height, max = 900) {
  const scale = Math.min(1, max / Math.max(width, height));
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data;
}

function LiveCamera({ onCode, onError }) {
  const videoRef = useRef(null);
  const handlers = useRef({ onCode, onError });
  handlers.current = { onCode, onError };
  useEffect(() => {
    let stream;
    let timer;
    let stopped = false;
    const canvas = document.createElement('canvas');
    const video = videoRef.current;
    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access requires HTTPS or localhost.');
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } });
        if (stopped) return stream.getTracks().forEach(track => track.stop());
        video.srcObject = stream;
        await video.play();
        if (stopped) return;
        timer = window.setInterval(() => {
          if (video.readyState < 2 || !video.videoWidth) return;
          const text = decode(canvas, video, video.videoWidth, video.videoHeight, 650);
          if (text) {
            window.clearInterval(timer);
            handlers.current.onCode(text);
          }
        }, 140);
      } catch (err) {
        if (!stopped) handlers.current.onError(err.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow camera access and try again.'
          : err.name === 'NotFoundError' ? 'No camera was found on this device.' : err.message);
      }
    }
    start();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach(track => track.stop());
    };
  }, []);
  return <div className="camera"><video ref={videoRef} playsInline muted aria-label="Live QR scanner" /><div aria-hidden="true" className="scan-guide" /></div>;
}

function savedAttempt(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key));
  } catch {
    return null;
  }
}

export default function GateScanner() {
  const { user, demo } = useSession();
  const events = useData('/gate/events');
  const storage = 'ticketlii-last-scan-' + user.id;
  const [pending, setPending] = useState(() => savedAttempt(storage));
  const [selected, setSelected] = useState(() => savedAttempt(storage)?.event || '');
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(() => Boolean(savedAttempt(storage)));
  const sending = useRef(false);

  function remember(attempt) {
    setPending(attempt);
    try {
      if (attempt) sessionStorage.setItem(storage, JSON.stringify(attempt));
      else sessionStorage.removeItem(storage);
    } catch {
      // The current scanner can still retry when browser storage is unavailable.
    }
  }

  async function validate(attempt) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setCamera(false);
    setError('');
    setResult(null);
    setOffline(false);
    remember(attempt);
    try {
      const reply = await api('/gate/events/' + attempt.event + '/scan', {
        method: 'POST', body: attempt, signal: AbortSignal.timeout(8000),
      });
      setResult(reply);
      remember(null);
    } catch (err) {
      if (err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429) {
        setError(err.message);
        remember(null);
      } else setOffline(true);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const checkCode = credential => validate({ event: selected, credential, attempt: crypto.randomUUID() });

  async function scanImage(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const image = await createImageBitmap(file);
      const decoded = decode(document.createElement('canvas'), image, image.width, image.height, 1600);
      image.close();
      if (decoded) await checkCode(decoded);
      else setError('No QR code was found in the image.');
    } catch {
      setError('This image could not be opened.');
    }
  }

  return <div className="page shell narrow">
    <SectionTitle title="Gate scanner">Validate single-use QR tickets for your assigned events.</SectionTitle>
    <ErrorBox>{events.error || error}</ErrorBox>{events.loading && <Loading />}
    {events.data?.length === 0 && !pending && <Empty icon={ScanLine} title="No assigned events">An administrator can assign you to an event.</Empty>}
    {(!!events.data?.length || pending) && <div className="panel stack form">
      <label>Event to scan<select aria-label="Event to scan" value={selected} disabled={!!pending || camera} onChange={e => { setSelected(e.target.value); setResult(null); setError(''); }}>
        <option value="">Choose an assigned event</option>
        {events.data?.map(event => <option value={event.id} key={event.id}>{event.title}{event.status === 'cancelled' ? ' (cancelled)' : ''}</option>)}
      </select></label>
      {camera && <LiveCamera onCode={checkCode} onError={message => { setCamera(false); setError(message); }} />}
      {!camera && !pending && !result && <div className="scanner-idle"><ScanLine size={46} /><p>Center the attendee’s QR code in the camera frame.</p></div>}
      {busy && <p role="status">Checking with Ticketlii…</p>}
      {offline && <Notice urgent><strong>No result. Pause entry.</strong> Check the last scan after your connection returns.</Notice>}
      {result && <div className={'scan-result ' + (result.accepted ? 'accepted' : 'rejected')} role="status">
        {result.accepted ? <CheckCircle2 size={34} /> : <CircleX size={34} />}
        <h2>{result.accepted ? 'Accepted' : 'Rejected'}</h2>
        <p>{result.holder ? result.holder + ' · ' : ''}{result.event}</p>
        <strong>{result.accepted ? 'Admission recorded' : result.reason}</strong>
      </div>}
      <div className="action-row">
        {camera && <button className="button secondary" onClick={() => setCamera(false)}>Stop camera</button>}
        {!camera && !pending && <button className="button primary" disabled={!selected} onClick={() => { setError(''); setResult(null); setCamera(true); }}>
          <Camera size={18} /> {result ? 'Scan next ticket' : 'Start camera'}</button>}
        {pending && <button className="button primary" disabled={busy} onClick={() => validate(pending)}>Check last scan</button>}
        {demo && !camera && !pending && selected && <label className="button secondary file-button"><Upload size={18} /> Scan QR image
          <input type="file" aria-label="Scan QR image" accept="image/*" onChange={scanImage} /></label>}
      </div>
    </div>}
  </div>;
}
