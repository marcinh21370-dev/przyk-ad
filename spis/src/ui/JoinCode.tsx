import { useEffect, useMemo, useState } from 'react';
import { collector, qrSvg } from '../data/qr';
import { Camera } from './Camera';
import { useScan } from './common';

/** Shows the package's QR codes one after another; the joining phone collects them in any order. */
export function QrShow({ chunks }: { chunks: string[] }) {
  const [i, setI] = useState(0);
  const [svg, setSvg] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    if (chunks.length < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % chunks.length), 900);
    return () => clearInterval(t);
  }, [chunks]);
  useEffect(() => void qrSvg(chunks[i]).then(setSvg, (e: Error) => setErr(e.message)), [chunks, i]);
  if (err) return <p className="error">{err}</p>;
  return (
    <div className="qr" data-testid="join-qr" data-chunk={chunks[i]}>
      <div dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="small muted">Kod {i + 1} z {chunks.length}{chunks.length > 1 ? ' — zmienia się sam, trzymaj aparat nieruchomo' : ''}</p>
      <h3>Kod tekstowy</h3>
      <p className="hint">Zamiast aparatu: wyślij ten kod pracownikowi (SMS, komunikator), a on wklei go w „Dołącz do spisu”.</p>
      <textarea readOnly rows={3} className="mono small wide" value={chunks.join(' ')} data-testid="join-text" onFocus={(e) => e.target.select()} />
      <button className="wide" onClick={() => void share(chunks.join(' '))}>Kopiuj / wyślij kod tekstowy</button>
    </div>
  );
}

async function share(text: string) {
  if (navigator.share) return navigator.share({ text }).catch(() => undefined);
  await navigator.clipboard?.writeText(text);
}

/** Camera on, collects the QR parts; calls onText with the whole package. */
export function QrScan({ onText }: { onText: (text: string) => void }) {
  const add = useMemo(collector, []);
  const [progress, setProgress] = useState('Skieruj aparat na kod na telefonie koordynatora.');
  const [on, setOn] = useState(true);
  useScan((s) => read(s.raw)); // a hardware 2D scanner reads the code too
  const read = (raw: string) => {
    const r = add(raw);
    if (!r) return setProgress('To nie jest kod dołączenia do spisu.');
    if (r.text) {
      setOn(false);
      onText(r.text);
    } else setProgress(`Odczytano ${r.got} z ${r.of} części…`);
  };
  return (
    <>
      <p className="small" data-testid="join-progress">{progress}</p>
      <label className="field"><span>albo wklej kod tekstowy</span>
        <textarea rows={2} className="mono small" data-testid="join-paste" onChange={(e) => e.target.value.trim().split(/\s+/).forEach(read)} />
      </label>
      {on ? <Camera onDetect={read} onClose={() => setOn(false)} /> : <button className="wide" onClick={() => setOn(true)}>Włącz kamerę</button>}
    </>
  );
}
