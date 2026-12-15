import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { DeviceSettings } from '../types';
import type { Source } from '../core/scan';

export interface RawScan { raw: string; source: Source; format?: string; gaps?: number[] }

export interface AppCtx {
  settings: DeviceSettings;
  saveSettings(s: DeviceSettings): Promise<void>;
  scanRef: { current: ((s: RawScan) => void) | null };
  persisted: boolean | null;
}
export const Ctx = createContext<AppCtx>(null as unknown as AppCtx);
export const useApp = () => useContext(Ctx);

/** While set (scanner check dialog), wedge scans go here instead of the screen. */
export const scanOverride: { current: ((s: RawScan) => void) | null } = { current: null };

/** Route the scanner (wedge, camera, manual) to the mounted screen. */
export function useScan(fn: (s: RawScan) => void) {
  const { scanRef } = useApp();
  const f = useRef(fn);
  f.current = fn;
  useEffect(() => {
    const h = (s: RawScan) => f.current(s);
    scanRef.current = h;
    return () => {
      if (scanRef.current === h) scanRef.current = null;
    };
  }, [scanRef]);
}

export const go = (hash: string) => (location.hash = hash);

export function useHash(): string[] {
  const [h, setH] = useState(location.hash);
  useEffect(() => {
    const on = () => setH(location.hash);
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return h.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
}

// ---- dialogs: promise-based, callable from async code (the scan queue awaits answers) ----
export interface Btn { id: string; label: string; kind?: 'primary' | 'danger' | 'plain' }
export interface DialogSpec {
  title: string;
  text?: ReactNode;
  buttons?: Btn[];
  input?: { label: string; value?: string; placeholder?: string };
  render?: (done: (id: string, value?: string) => void) => ReactNode;
}
type Answer = { id: string; value?: string };
let current: { spec: DialogSpec; resolve: (a: Answer) => void } | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function ask(spec: DialogSpec): Promise<Answer> {
  return new Promise((resolve) => {
    current = { spec, resolve: (a) => { current = null; emit(); resolve(a); } };
    emit();
  });
}
export const dialogOpen = () => current !== null;

export function DialogHost() {
  const d = useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => current);
  const [value, setValue] = useState('');
  useEffect(() => setValue(d?.spec.input?.value ?? ''), [d]);
  if (!d) return null;
  const { spec, resolve } = d;
  return (
    <div className="dialog-back" role="dialog" aria-modal="true" aria-label={spec.title}>
      <div className="dialog">
        <h2>{spec.title}</h2>
        {spec.text && <div className="dialog-text">{spec.text}</div>}
        {spec.input && (
          <label className="field">
            {spec.input.label}
            <input autoFocus value={value} placeholder={spec.input.placeholder} onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && resolve({ id: 'ok', value })} />
          </label>
        )}
        {spec.render?.((id, v) => resolve({ id, value: v }))}
        <div className="dialog-buttons">
          {(spec.buttons ?? [{ id: 'ok', label: 'OK', kind: 'primary' }]).map((b) => (
            <button key={b.id} className={b.kind ?? 'plain'} onClick={() => resolve({ id: b.id, value })}>{b.label}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

export const info = (title: string, text?: ReactNode) => ask({ title, text, buttons: [{ id: 'ok', label: 'OK', kind: 'primary' }] });
export const confirm = async (title: string, text?: ReactNode, yes = 'Tak', danger = false) =>
  (await ask({ title, text, buttons: [{ id: 'no', label: 'Anuluj' }, { id: 'yes', label: yes, kind: danger ? 'danger' : 'primary' }] })).id === 'yes';

/** KAL-1 on-screen keypad: big keys, no system keyboard. */
export function Keypad({ onKey }: { onKey: (k: string) => void }) {
  const keys = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '0', ',', '⌫', '+', '(', ')', 'C'];
  return (
    <div className="keypad">
      {keys.map((k) => (
        <button key={k} type="button" className={/\d|,/.test(k) ? 'key num' : 'key op'} onPointerDown={(e) => e.preventDefault()} onClick={() => onKey(k)} aria-label={k === '⌫' ? 'Usuń znak' : k === 'C' ? 'Wyczyść' : k}>
          {k}
        </button>
      ))}
    </div>
  );
}

export function applyKey(expr: string, k: string): string {
  if (k === '⌫') return expr.slice(0, -1);
  if (k === 'C') return '';
  return expr + ({ '÷': '/', '×': '*', '−': '-' }[k] ?? k);
}

export const prettyExpr = (e: string) => e.replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−');

/** Filter for hardware-keyboard typing into a quantity field. */
export const cleanExpr = (v: string) => v.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/[^0-9,.+\-*/() ]/g, '');

/** NF-2: fixed-height rows, only the visible ones are rendered (10 000 entries stay smooth). */
export function VirtualList<T>({ items, height, render, rowKey }: { items: T[]; height: number; render: (x: T, i: number) => ReactNode; rowKey: (x: T) => string }) {
  const [top, setTop] = useState(0);
  const [view, setView] = useState(600);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => setView(ref.current?.clientHeight || 600), []);
  const first = Math.max(0, Math.floor(top / height) - 5);
  const last = Math.min(items.length, Math.ceil((top + view) / height) + 5);
  return (
    <div className="vlist" ref={ref} onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
      <div style={{ height: items.length * height, position: 'relative' }}>
        {items.slice(first, last).map((x, k) => (
          <div key={rowKey(x)} className="vrow" style={{ position: 'absolute', top: (first + k) * height, height, left: 0, right: 0 }}>{render(x, first + k)}</div>
        ))}
      </div>
    </div>
  );
}

export function Screen({ title, back, children, actions }: { title: ReactNode; back?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="screen">
      <header className="bar">
        {back !== undefined && <button className="back" aria-label="Wstecz" onClick={() => go(back)}>‹</button>}
        <h1>{title}</h1>
        {actions}
      </header>
      <main className="content">{children}</main>
    </div>
  );
}
