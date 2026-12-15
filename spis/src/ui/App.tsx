import { useEffect, useMemo, useRef, useState } from 'react';
import type { DeviceSettings } from '../types';
import { loadSettings, saveSettings as persistSettings } from '../db';
import { Wedge, type Snapshot } from '../core/wedge';
import { Ctx, DialogHost, scanOverride, useHash, type AppCtx, type RawScan } from './common';
import { feedback, prefs, unlockAudio } from './feedback';
import { Counting } from './Counting';
import { Home } from './Home';
import { InventoryScreen } from './InventoryScreen';
import { Entries } from './Entries';
import { Summary } from './Summary';
import { SettingsScreen } from './SettingsScreen';
import { Diag } from './Diag';
import { Report, Xray } from './Report';
import { PrintForm, PrintSession } from './Print';
import { Vision } from './Vision';
import { Example } from './Example';
import { Patterns } from './Patterns';
import { Database, RackEdit } from './Database';

/** SKN-3: the field that received the first characters of a scan gets its value back (React sees an input event). */
function snapshot(t: EventTarget | null): Snapshot | null {
  if (!(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement)) return null;
  const v = t.value;
  return {
    restore() {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(t), 'value')!.set!.call(t, v);
      t.dispatchEvent(new Event(t instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    },
  };
}

export function App() {
  const [settings, setSettings] = useState<DeviceSettings | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const scanRef = useRef<((s: RawScan) => void) | null>(null);
  const wedge = useRef<Wedge | null>(null);
  const route = useHash();

  useEffect(() => {
    void loadSettings().then(setSettings);
    // DAN-3: ask the browser not to evict the database.
    void navigator.storage?.persist?.().then(setPersisted, () => setPersisted(false));
  }, []);

  useEffect(() => {
    if (!settings) return;
    prefs.sound = settings.sound;
    prefs.vibrate = settings.vibrate;
    document.documentElement.dataset.theme = settings.theme;
    const opts = { prefix: settings.prefix, maxGap: settings.maxGap, minLen: settings.minLen };
    if (wedge.current) wedge.current.opts = opts;
    else wedge.current = new Wedge(opts, ({ raw, gaps }) => {
      const to = scanOverride.current ?? scanRef.current;
      if (to) to({ raw, gaps, source: 'wedge' });
      else feedback('warn'); // this screen does not take scans: say so instead of silence
    }, snapshot);
  }, [settings]);

  useEffect(() => {
    // Capture phase: the scanner is seen before any field or button handles the keys.
    const onKey = (e: KeyboardEvent) => {
      unlockAudio();
      if (!e.isComposing) wedge.current?.key(e);
    };
    addEventListener('keydown', onKey, true);
    addEventListener('pointerdown', unlockAudio, true);
    return () => {
      removeEventListener('keydown', onKey, true);
      removeEventListener('pointerdown', unlockAudio, true);
    };
  }, []);

  const ctx = useMemo<AppCtx | null>(() => settings && {
    settings,
    persisted,
    scanRef,
    async saveSettings(s) {
      await persistSettings(s);
      setSettings(s);
    },
  }, [settings, persisted]);

  if (!ctx) return <div className="screen"><main className="content">Ładowanie…</main></div>;
  const [page, id] = route;
  return (
    <Ctx.Provider value={ctx}>
      {page === 'count' && id ? <Counting key={id + (route[2] ?? '')} sessionId={id} view={route[2]} />
        : page === 'inv' && id ? <InventoryScreen key={id} inventoryId={id} />
        : page === 'entries' && id ? <Entries key={id} sessionId={id} />
        : page === 'summary' && id ? <Summary key={id} sessionId={id} />
        : page === 'vision' && id ? <Vision key={id} sessionId={id} />
        : page === 'report' && id ? <Report key={id} inventoryId={id} />
        : page === 'xray' && id ? <Xray key={id} inventoryId={id} />
        : page === 'print' && id ? <PrintSession key={id} sessionId={id} />
        : page === 'form' && id ? <PrintForm key={id} inventoryId={id} />
        : page === 'settings' ? <SettingsScreen />
        : page === 'diag' ? <Diag />
        : page === 'example' ? <Example />
        : page === 'patterns' ? <Patterns />
        : page === 'db' && id ? <RackEdit key={id} rackId={id} />
        : page === 'db' ? <Database />
        : <Home />}
      <DialogHost />
    </Ctx.Provider>
  );
}
