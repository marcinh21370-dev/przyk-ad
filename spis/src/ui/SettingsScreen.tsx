import { useState } from 'react';
import type { DeviceSettings } from '../types';
import { info, Screen, useApp, go } from './common';

/** Device settings: scanner (SKN-3/4), feedback (SKN-10), theme (NF-3). */
export function SettingsScreen() {
  const app = useApp();
  const [s, setS] = useState<DeviceSettings>(app.settings);
  const set = <K extends keyof DeviceSettings>(k: K, v: DeviceSettings[K]) => setS({ ...s, [k]: v });

  const save = async () => {
    if (s.prefix.length > 1) return info('Prefiks: jeden znak');
    if (s.replacement.length > 1) return info('Zamiennik ⟨GS⟩: jeden znak');
    if (!(s.maxGap >= 10 && s.maxGap <= 500)) return info('Próg odstępu: 10–500 ms');
    if (!(s.minLen >= 2 && s.minLen <= 20)) return info('Minimalna długość: 2–20 znaków');
    // Changing the replacement invalidates the separator check (SKN-11).
    const sepStatus = s.replacement !== app.settings.replacement ? 'unknown' : s.sepStatus;
    await app.saveSettings({ ...s, deviceName: s.deviceName.trim() || app.settings.deviceName, sepStatus });
    await info('Zapisano ustawienia');
    go('#/');
  };

  return (
    <Screen title="Ustawienia urządzenia" back="#/">
      <label className="field"><span>Nazwa urządzenia (w eksporcie)</span><input value={s.deviceName} onChange={(e) => set('deviceName', e.target.value)} /></label>
      <button className="wide" onClick={() => go('#/example')}>Przykład krok po kroku (dla nowych użytkowników)</button>
      <h2>Skaner sprzętowy (tryb klawiatury)</h2>
      <label className="field"><span>Prefiks skanera (zalecany, np. ~; puste = rozpoznawanie po tempie)</span><input value={s.prefix} maxLength={1} onChange={(e) => set('prefix', e.target.value)} data-testid="set-prefix" /></label>
      <label className="field"><span>Próg odstępu między znakami [ms] (zmierz w Diagnostyce)</span><input type="number" inputMode="numeric" value={s.maxGap} onChange={(e) => set('maxGap', Number(e.target.value))} data-testid="set-gap" /></label>
      <label className="field"><span>Minimalna długość skanu [znaki]</span><input type="number" inputMode="numeric" value={s.minLen} onChange={(e) => set('minLen', Number(e.target.value))} /></label>
      <label className="field"><span>Zamiennik ⟨GS⟩ ustawiony w skanerze (np. |)</span><input value={s.replacement} maxLength={1} onChange={(e) => set('replacement', e.target.value)} /></label>
      <div className="small">Separatory: {s.sepStatus === 'ok' ? 'sprawdzone ✓' : 'niesprawdzone — kody 2D ze skanera są odrzucane do czasu testu skanera'} {s.sepStatus === 'ok' && <button className="link" onClick={() => set('sepStatus', 'unknown')}>Sprawdź ponownie</button>}</div>
      <h2>Sygnały i wygląd</h2>
      <label className="check-inline"><input type="checkbox" checked={s.sound} onChange={(e) => set('sound', e.target.checked)} /> Dźwięk</label>
      <label className="check-inline"><input type="checkbox" checked={s.vibrate} onChange={(e) => set('vibrate', e.target.checked)} /> Wibracja</label>
      <div className="field"><span>Motyw</span>
        <div className="modes">{([['auto', 'Systemowy'], ['light', 'Jasny'], ['dark', 'Ciemny']] as const).map(([v, l]) => <button key={v} className={s.theme === v ? 'on' : ''} aria-pressed={s.theme === v} onClick={() => set('theme', v)}>{l}</button>)}</div>
      </div>
      <div className="small muted">Trwały zapis danych: {app.persisted ? 'przyznany' : app.persisted === false ? 'nieprzyznany — zainstaluj aplikację' : 'sprawdzanie…'} · wersja {__BUILD__}</div>
      <button className="primary wide" onClick={() => void save()}>Zapisz</button>
    </Screen>
  );
}
