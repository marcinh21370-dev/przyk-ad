import { useCallback, useEffect, useRef, useState } from 'react';
import { classify, describeParsed, visible, type Source } from '../core/scan';
import { keyChar } from '../core/wedge';
import { suggestGap } from '../core/scannerCheck';
import { GS } from '../core/gs1';
import { share } from '../data/io';
import { ask, info, Screen, useApp, useScan } from './common';
import { Camera } from './Camera';
import { ScannerCheck } from './ScannerCheck';

interface Read { raw: string; source: Source; format?: string; gaps: number[]; detected?: boolean; ts: string }

// Kept for the app's lifetime so reads survive leaving the screen.
const reads: Read[] = [];

/** SKN-11: raw keystrokes with timing (independent of scan detection), parse preview, export as test data. */
export function Diag() {
  const app = useApp();
  const [, setN] = useState(0);
  const [cam, setCam] = useState(false);
  const lastWedge = useRef<string | null>(null);
  const add = (r: Read) => {
    reads.unshift(r);
    setN((n) => n + 1);
  };

  useScan((s) => {
    if (s.source === 'wedge') lastWedge.current = s.raw; // arrives just before the recorder sees the suffix
    else add({ raw: s.raw, source: s.source, format: s.format, gaps: [], ts: new Date().toISOString() });
  });

  useEffect(() => {
    let buf = '', gaps: number[] = [], last = 0;
    const onKey = (e: KeyboardEvent) => {
      const c = keyChar(e);
      if (c === null) return;
      if (c === '\n' || c === '\t') {
        if (buf) {
          const raw = app.settings.prefix && buf.startsWith(app.settings.prefix) ? buf.slice(1) : buf;
          add({ raw, source: 'wedge', gaps, detected: lastWedge.current === raw, ts: new Date().toISOString() });
        }
        buf = '';
        gaps = [];
        lastWedge.current = null;
        return;
      }
      if (buf) gaps.push(e.timeStamp - last);
      buf += c;
      last = e.timeStamp;
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  }, [app.settings.prefix]);

  const onDetect = useCallback((raw: string, format: string) => add({ raw, source: 'camera', format, gaps: [], ts: new Date().toISOString() }), []);
  const closeCam = useCallback(() => setCam(false), []);

  const opts = { replacement: app.settings.replacement, separatorsOk: app.settings.sepStatus === 'ok' };
  const allGaps = reads.filter((r) => r.source === 'wedge' && r.raw.length >= 4).flatMap((r) => r.gaps);
  const suggested = allGaps.length ? suggestGap(allGaps) : null;
  /** Canonical form for tests/fixtures/labels.txt: replacement char back to ⟨GS⟩, AIM kept. */
  const canonical = (raw: string) => visible((app.settings.replacement ? raw.split(app.settings.replacement).join(GS) : raw));

  const exportReads = async () => {
    const lines = [
      `# Odczyty z Diagnostyki (SKN-11): ${app.settings.deviceName}, ${new Date().toLocaleString('pl-PL')}; prefiks „${app.settings.prefix}”, próg ${app.settings.maxGap} ms`,
      ...[...reads].reverse().map((r) => {
        const raw = canonical(r.raw);
        return `${raw} ⇒ ${describeParsed(classify(raw, 'wedge', { separatorsOk: true }).parsed)}`;
      }),
    ];
    try {
      await share(lines.join('\n') + '\n', `odczyty_${app.settings.deviceName.replace(/\W+/g, '_')}_${Date.now()}.txt`, 'text/plain');
    } catch (e) {
      await info('Nie udostępniono', (e as Error).message);
    }
  };

  const manual = async () => {
    const a = await ask({ title: 'Wpisz odczyt', text: 'Znaki sterujące jako ⟨GS⟩ ⟨RS⟩ ⟨EOT⟩.', input: { label: 'Odczyt' }, buttons: [{ id: 'no', label: 'Anuluj' }, { id: 'ok', label: 'Dodaj', kind: 'primary' }] });
    if (a.id === 'ok' && a.value) add({ raw: a.value, source: 'manual', gaps: [], ts: new Date().toISOString() });
  };

  return (
    <Screen title="Diagnostyka skanera" back="#/">
      <p className="small">Zeskanuj etykiety skanerem sprzętowym albo kamerą. Każdy odczyt pokazuje surowe znaki, odstępy między znakami i wynik parsera. Odczyty z pilotażu wyeksportuj jako dane testowe.</p>
      <div className="row3">
        <button onClick={() => void ask({ title: 'Test skanera', render: (done) => <ScannerCheck done={done} />, buttons: [{ id: 'x', label: 'Zamknij' }] })}>Test skanera</button>
        <button onClick={() => setCam(!cam)}>{cam ? 'Kamera ✕' : 'Kamera'}</button>
        <button onClick={() => void manual()}>Wpisz</button>
      </div>
      {cam && <Camera onDetect={onDetect} onClose={closeCam} />}
      <div className="card small">
        Próg: {app.settings.maxGap} ms · prefiks: {app.settings.prefix || 'brak'} · zamiennik ⟨GS⟩: {app.settings.replacement || 'brak'} · separatory: {app.settings.sepStatus === 'ok' ? 'sprawdzone' : 'niesprawdzone'}
        {suggested !== null && (
          <div>
            Zmierzony odstęp: max {Math.max(...allGaps).toFixed(0)} ms → zalecany próg <b>{suggested} ms</b>{' '}
            {suggested > app.settings.maxGap && <button className="link" onClick={() => void app.saveSettings({ ...app.settings, maxGap: suggested })}>Ustaw</button>}
          </div>
        )}
      </div>
      <div className="row2">
        <button disabled={!reads.length} onClick={() => void exportReads()}>Eksportuj odczyty ({reads.length})</button>
        <button disabled={!reads.length} onClick={() => { reads.length = 0; setN((n) => n + 1); }}>Wyczyść</button>
      </div>
      <ul className="reads" data-testid="reads">
        {reads.map((r, i) => {
          const s = classify(r.raw, r.source, opts, r.format);
          const max = r.gaps.length ? Math.max(...r.gaps) : 0;
          return (
            <li key={reads.length - i} className={s.parsed.kind === 'error' ? 'err' : ''}>
              <div className="mono break">{visible(r.raw)}</div>
              <div className="small">{describeParsed(s.parsed)}</div>
              <div className="small muted">
                {r.source === 'wedge' ? `skaner · ${r.raw.length} zn. · odstęp max ${max.toFixed(0)} ms · ${r.detected ? 'rozpoznany jako skan' : 'NIE rozpoznany jako skan (wolniej niż próg lub za krótki)'}` : r.source === 'camera' ? `kamera · ${r.format}` : 'wpisany'}
                {s.aim ? ` · AIM ${s.aim}` : ''}
              </div>
            </li>
          );
        })}
      </ul>
    </Screen>
  );
}
