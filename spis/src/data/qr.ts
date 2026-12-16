import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';

/** Joining by camera: the package, compressed, split over several QR codes shown one after another. */
const PREFIX = 'SPIS1';
const SIZE = 800; // characters of base64 per QR, small enough for a phone camera at arm's length

const b64 = (u: Uint8Array) => btoa(Array.from(u, (c) => String.fromCharCode(c)).join(''));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function toChunks(text: string): string[] {
  const data = b64(deflateSync(strToU8(text), { level: 9 }));
  const id = Math.random().toString(36).slice(2, 6);
  const n = Math.ceil(data.length / SIZE);
  return Array.from({ length: n }, (_, i) => `${PREFIX}|${id}|${i + 1}|${n}|${data.slice(i * SIZE, (i + 1) * SIZE)}`);
}

/** Collects chunks read in any order. Returns progress, or the whole text once every part is in. */
export function collector() {
  let id = '';
  let parts: string[] = [];
  return (raw: string): { got: number; of: number; text?: string } | null => {
    const m = /^SPIS1\|(\w+)\|(\d+)\|(\d+)\|(.*)$/s.exec(raw);
    if (!m) return null;
    const [, cid, i, n, data] = m;
    if (cid !== id) [id, parts] = [cid, new Array(+n).fill('')]; // a newer code restarts the collection
    parts[+i - 1] = data;
    const got = parts.filter(Boolean).length;
    if (got < +n) return { got, of: +n };
    try {
      return { got, of: +n, text: strFromU8(inflateSync(unb64(parts.join('')))) };
    } catch {
      return null; // a part cut short (half-pasted text): wait for the rest
    }
  };
}

let writer: Promise<typeof import('zxing-wasm/writer')> | null = null;

export async function qrSvg(text: string): Promise<string> {
  writer ??= (async () => {
    const [mod, { default: url }] = await Promise.all([import('zxing-wasm/writer'), import('zxing-wasm/writer/zxing_writer.wasm?url')]);
    // Local .wasm, otherwise the library fetches it from a CDN (NF-1).
    await mod.prepareZXingModule({ overrides: { locateFile: (p: string, prefix: string) => (p.endsWith('.wasm') ? new URL(url, location.href).href : prefix + p) }, fireImmediately: true });
    return mod;
  })();
  const r = await (await writer).writeBarcode(text, { format: 'QRCode', ecLevel: 'L' });
  if (r.error) throw new Error(r.error);
  // Zint's SVG has only width/height, so CSS would enlarge the canvas but not the code: add a viewBox.
  return r.svg.replace(/<svg width="(\d+)" height="(\d+)"/, '<svg viewBox="0 0 $1 $2" shape-rendering="crispEdges"');
}
