/** SKN-3: keyboard-wedge scanner detection (prefix mode or inter-key timing). Pure; DOM bits injected. */
export interface WedgeOpts { prefix: string; maxGap: number; minLen: number }

export interface KeyEv {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  timeStamp: number;
  target: EventTarget | null;
  preventDefault(): void;
  stopPropagation(): void;
}

export interface WedgeScan { raw: string; gaps: number[] }

export interface Snapshot { restore(): void }

const CTRL: Record<string, string> = { ']': '\x1d', '^': '\x1e', '6': '\x1e', '@': '\x00', '[': '\x1b', '\\': '\x1c', '_': '\x1f', '-': '\x1f' };

/** Character a key event stands for; scanners send GS/RS/EOT as Ctrl+] / Ctrl+^ / Ctrl+D. */
export function keyChar(e: Pick<KeyEv, 'key' | 'ctrlKey' | 'altKey' | 'metaKey'>): string | null {
  const k = e.key;
  if (k === 'Enter') return '\n';
  if (k === 'Tab') return '\t';
  if (k.length !== 1 || e.metaKey) return null;
  if (e.ctrlKey && !e.altKey) {
    if (CTRL[k]) return CTRL[k];
    const u = k.toUpperCase();
    return u >= 'A' && u <= 'Z' ? String.fromCharCode(u.charCodeAt(0) - 64) : null;
  }
  return k; // includes AltGr (Ctrl+Alt) characters such as ą
}

const PREFIX_TIMEOUT = 300;

export class Wedge {
  private buf = '';
  private gaps: number[] = [];
  private last = -Infinity;
  private inPrefix = false;
  private snap: Snapshot | null = null;

  constructor(
    public opts: WedgeOpts,
    private onScan: (s: WedgeScan) => void,
    private snapshot: (t: EventTarget | null) => Snapshot | null = () => null,
  ) {}

  key(e: KeyEv): void {
    const c = keyChar(e);
    if (c === null) return;
    const t = e.timeStamp;
    const end = c === '\n' || c === '\t';
    const { prefix, maxGap, minLen } = this.opts;

    if (this.inPrefix && t - this.last > PREFIX_TIMEOUT) this.inPrefix = false; // abandoned prefix
    if (this.inPrefix) {
      // Everything between prefix and suffix belongs to the scan, never to form fields.
      e.preventDefault();
      e.stopPropagation();
      if (end) {
        this.inPrefix = false;
        if (this.buf) this.onScan({ raw: this.buf, gaps: this.gaps });
        this.buf = '';
      } else {
        if (this.buf) this.gaps.push(t - this.last);
        this.buf += c;
      }
      this.last = t;
      return;
    }
    if (prefix && c === prefix) {
      e.preventDefault();
      e.stopPropagation();
      this.inPrefix = true;
      this.buf = '';
      this.gaps = [];
      this.last = t;
      return;
    }

    if (end) {
      if (this.buf.length >= minLen && t - this.last <= maxGap) {
        e.preventDefault();
        e.stopPropagation();
        this.snap?.restore(); // the focused field gets its previous value back
        this.onScan({ raw: this.buf, gaps: this.gaps });
      }
      this.buf = '';
      this.gaps = [];
      this.snap = null;
      this.last = -Infinity;
      return;
    }
    if (t - this.last > maxGap) {
      this.buf = '';
      this.gaps = [];
      this.snap = this.snapshot(e.target);
    } else {
      this.gaps.push(t - this.last);
      if (c < ' ') e.preventDefault(); // Ctrl+D etc. inside a burst must not reach the browser
    }
    this.buf += c;
    this.last = t;
  }
}
