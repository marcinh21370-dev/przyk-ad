import { useEffect, useState } from 'react';
import { useApp, scanOverride } from './common';
import { checkTestScan, suggestGap } from '../core/scannerCheck';
import { visible } from '../core/scan';

const MSG = {
  ok: 'Separatory ⟨GS⟩ ⟨RS⟩ ⟨EOT⟩ dochodzą — kody 2D będą parsowane.',
  replacement: 'Zamiennik działa — kody 2D będą parsowane.',
  missing: 'Separatory NIE dochodzą. Ustaw w skanerze zamianę ⟨GS⟩ na znak (np. |), wpisz go poniżej i zeskanuj ponownie. Do tego czasu kody 2D są odrzucane.',
  unknown: 'To nie jest etykieta testowa (strona „Kody testowe” → „Etykieta testowa”).',
};

/** SKN-11 at session start and in Diagnostics: scan the test label, verify separators, measure gaps. */
export function ScannerCheck({ done }: { done: (id: string, value?: string) => void }) {
  const app = useApp();
  const [rep, setRep] = useState(app.settings.replacement);
  const [res, setRes] = useState<{ raw: string; gaps: number[]; r: ReturnType<typeof checkTestScan> } | null>(null);

  useEffect(() => {
    scanOverride.current = (s) => {
      if (s.source === 'wedge') setRes({ raw: s.raw, gaps: s.gaps ?? [], r: checkTestScan(s.raw, rep) });
    };
    return () => {
      scanOverride.current = null;
    };
  }, [rep]);

  const maxGap = res?.gaps.length ? Math.max(...res.gaps) : 0;
  const passed = res && (res.r.result === 'ok' || res.r.result === 'replacement');
  const finish = async () => {
    const r = res!.r;
    await app.saveSettings({ ...app.settings, replacement: rep, sepStatus: 'ok' });
    done('ok', `${r.label}: ${r.result}${r.aim ? `, AIM ${r.aim}` : ', bez AIM'}, max odstęp ${maxGap.toFixed(0)} ms`);
  };

  return (
    <div className="check">
      <p>Zeskanuj skanerem sprzętowym <b>etykietę testową</b> (strona „Kody testowe”). Jeśli po skanie nic się nie pojawia, skaner nadaje wolniej niż próg {app.settings.maxGap} ms — zmierz to w Diagnostyce albo ustaw prefiks.</p>
      {res && (
        <div className={`check-res ${passed ? 'ok' : 'err'}`} data-testid="check-result">
          <div className="mono small break">{visible(res.raw)}</div>
          <div>{MSG[res.r.result]}</div>
          <div className="small muted">
            {res.r.aim ? `Skaner wysyła identyfikator AIM ${res.r.aim}.` : 'Skaner nie wysyła identyfikatora AIM (zalecane włączenie).'} Odstęp między znakami: max {maxGap.toFixed(0)} ms, próg {app.settings.maxGap} ms
            {maxGap > app.settings.maxGap * 0.7 && ` — zalecany próg ${suggestGap(res.gaps)} ms (Ustawienia).`}
          </div>
        </div>
      )}
      {res?.r.result === 'missing' && (
        <label className="field">
          Zamiennik ⟨GS⟩ ustawiony w skanerze
          <input value={rep} maxLength={1} onChange={(e) => setRep(e.target.value)} placeholder="np. |" />
        </label>
      )}
      {passed && <button className="primary wide" onClick={finish}>Gotowe — skaner sprawny</button>}
    </div>
  );
}
