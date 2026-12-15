import { GS, parseGs1 } from './gs1';

export const RS = '\x1e';
export const EOT = '\x04';

export type Mh10Result =
  | { ok: true; di: Record<string, string>; order: string[]; ai?: Record<string, string> }
  | { ok: false; error: string };

/**
 * ANSI MH10.8.2 / ECIA EIGP-114 envelope: `[)>` RS `06` GS DI-fields… RS EOT.
 * RS and EOT are optional, so a scanner that only replaces GS still parses (SKN-11).
 */
export function parseMh10(s: string): Mh10Result {
  if (!s.startsWith('[)>')) return { ok: false, error: 'Brak nagłówka [)>' };
  const body = s.slice(3).replace(/\x04$/, '');
  const di: Record<string, string> = {};
  const order: string[] = [];
  let ai: Record<string, string> | undefined;
  for (const seg of body.split(RS)) {
    if (!seg) continue;
    const [fmt, ...fields] = seg.split(GS);
    if (fmt === '06') {
      for (const f of fields) {
        if (!f) continue;
        const m = /^(\d{0,3}[A-Z])([\s\S]*)$/.exec(f); // empty data is legal (e.g. empty K = PO)
        if (!m) return { ok: false, error: `Niepoprawne pole „${f}”` };
        if (m[1] in di) {
          if (di[m[1]] !== m[2]) return { ok: false, error: `Pole ${m[1]} powtórzone z inną wartością` };
          continue;
        }
        di[m[1]] = m[2];
        order.push(m[1]);
      }
    } else if (fmt === '05') {
      const g = parseGs1(fields.join(GS));
      if (!g.ok) return { ok: false, error: g.error };
      ai = { ...ai, ...g.ai };
    } else {
      return { ok: false, error: fields.length ? `Nieobsługiwany format ${fmt}` : 'Brak separatorów ⟨GS⟩' };
    }
  }
  if (!order.length && !ai) return { ok: false, error: 'Pusta etykieta' };
  if ('Q' in di && !/^\d+$/.test(di.Q)) return { ok: false, error: `Q nie jest liczbą: ${di.Q}` };
  return { ok: true, di, order, ai };
}

/** Single MH10 field encoded alone in a 1D barcode (SKN-6, D7). */
export function parseDiField(s: string): { di: string; value: string } | null {
  const m = /^(1P|P|Q|1T|10D|9D|4L|3S)(.+)$/.exec(s);
  if (!m) return null;
  const [, di, value] = m;
  if (di === 'Q' && !/^\d+$/.test(value)) return null;
  if ((di === '10D' || di === '9D') && !/^\d{4}$/.test(value)) return null;
  if (di === '4L' && !/^[A-Z]{2}$/.test(value)) return null;
  return { di, value };
}
