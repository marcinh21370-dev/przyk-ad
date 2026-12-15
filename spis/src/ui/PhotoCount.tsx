import { useEffect, useRef, useState, type MouseEvent as RMouseEvent } from 'react';
import { detectBlobs } from '../core/blobs';

interface Mark { x: number; y: number; auto: boolean; merged?: boolean }
export interface PhotoResult {
  n: number;
  markers: [number, number][];
  dataUrl: string; w: number; h: number; bytes: number;
  /** AK-17: how good the suggestions were — auto proposed, kept by the person, added by hand. */
  stats: { auto: number; kept: number; added: number; merged: number };
}

const MAX_THUMB = 200 * 1024;
const VIEW = 1600; // drawing resolution of the long side

function drawMarks(ctx: CanvasRenderingContext2D, marks: Mark[], w: number, h: number) {
  const r = Math.max(7, Math.round(Math.max(w, h) / 90));
  ctx.lineWidth = Math.max(2, r / 4);
  ctx.font = `bold ${Math.round(r * 1.1)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  marks.forEach((m, i) => {
    const x = m.x * w, y = m.y * h;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = m.merged ? 'rgba(255,200,0,0.85)' : m.auto ? 'rgba(0,150,255,0.75)' : 'rgba(30,190,90,0.85)';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.fillStyle = '#000';
    ctx.fillText(String(i + 1), x, y);
  });
}

/** Thumbnail with the approved markers, JPEG, at most 200 KB (XR-4 evidence). */
export async function thumbnail(img: ImageBitmap, marks: Mark[] = []) {
  for (const side of [1024, 768, 512, 384]) {
    const k = Math.min(1, side / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    drawMarks(ctx, marks, c.width, c.height);
    for (const q of [0.8, 0.6, 0.45]) {
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', q));
      if (blob && blob.size <= MAX_THUMB) {
        const dataUrl = await new Promise<string>((r) => {
          const fr = new FileReader();
          fr.onload = () => r(fr.result as string);
          fr.readAsDataURL(blob);
        });
        return { dataUrl, w: c.width, h: c.height, bytes: blob.size };
      }
    }
  }
  throw new Error('Nie udało się zmniejszyć miniatury do 200 KB');
}

/**
 * XR-4: the person places numbered markers (tap; tap again removes; zoom; undo). Automatic detection only
 * proposes markers and paints stuck-together objects yellow. Result = markers approved by the person.
 */
export function PhotoCount({ file, done }: { file: File; done: (id: string, v?: string) => void }) {
  const [img, setImg] = useState<ImageBitmap | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [hist, setHist] = useState<Mark[][]>([]);
  const [zoom, setZoom] = useState(1);
  const [dark, setDark] = useState(true);
  const [auto, setAuto] = useState(0);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    createImageBitmap(file, { imageOrientation: 'from-image' }).then(setImg, () => setErr('Nie można odczytać zdjęcia'));
  }, [file]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !img) return;
    const k = Math.min(1, VIEW / Math.max(img.width, img.height));
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    drawMarks(ctx, marks, c.width, c.height);
  }, [img, marks]);

  const change = (next: Mark[]) => {
    setHist([...hist, marks]);
    setMarks(next);
  };

  const tap = (e: RMouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    const near = Math.max(14, r.width / 70) / r.width; // a finger, in image fractions
    const hit = marks.findIndex((m) => Math.hypot((m.x - x) * r.width, (m.y - y) * r.height) / r.width < near);
    change(hit >= 0 ? marks.filter((_, i) => i !== hit) : [...marks, { x, y, auto: false }]);
  };

  const suggest = () => {
    if (!img) return;
    const k = Math.min(1, 800 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const px = ctx.getImageData(0, 0, c.width, c.height).data;
    const gray = new Uint8Array(c.width * c.height);
    for (let i = 0; i < gray.length; i++) gray[i] = (px[i * 4] * 299 + px[i * 4 + 1] * 587 + px[i * 4 + 2] * 114) / 1000;
    const found = detectBlobs(gray, c.width, c.height, dark);
    setAuto(found.length);
    change([...marks.filter((m) => !m.auto), ...found.map((f) => ({ x: f.x, y: f.y, auto: true, merged: f.merged }))]);
  };

  const approve = async () => {
    if (!img) return;
    setBusy(true);
    try {
      const t = await thumbnail(img, marks);
      const kept = marks.filter((m) => m.auto).length;
      const res: PhotoResult = {
        n: marks.length, markers: marks.map((m) => [+m.x.toFixed(4), +m.y.toFixed(4)]), ...t,
        stats: { auto, kept, added: marks.length - kept, merged: marks.filter((m) => m.merged).length },
      };
      done('ok', JSON.stringify(res));
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  if (err) return <div className="banner warn">{err}</div>;
  const merged = marks.filter((m) => m.merged).length;
  return (
    <div className="photo">
      <div className="small muted">Dotknij obiekt: numerowany znacznik. Dotknij znacznik: usuwa go. Podpowiedzi są tylko propozycją; żółte = zlepione obiekty, dodaj brakujące.</div>
      <div className="photo-view">
        <canvas ref={canvas} onClick={tap} style={{ width: `${zoom * 100}%` }} data-testid="photo-canvas" aria-label="Zdjęcie do liczenia" />
      </div>
      <div className="row4">
        <button onClick={suggest} disabled={!img}>Podpowiedz</button>
        <button onClick={() => setDark(!dark)} aria-pressed={!dark}>{dark ? 'Obiekty ciemne' : 'Obiekty jasne'}</button>
        <button onClick={() => setZoom(Math.max(1, zoom / 2))} disabled={zoom === 1} aria-label="Pomniejsz">−</button>
        <button onClick={() => setZoom(Math.min(8, zoom * 2))} aria-label="Powiększ">+</button>
      </div>
      <div className="row2">
        <button onClick={() => { setMarks(hist.at(-1) ?? []); setHist(hist.slice(0, -1)); }} disabled={!hist.length}>Cofnij</button>
        <button onClick={() => change([])} disabled={!marks.length}>Wyczyść</button>
      </div>
      <div className="big-qty" data-testid="photo-count">{marks.length} szt. <span className="small muted">{auto ? `podpowiedzi: ${auto}` : ''}{merged ? ` · zlepione: ${merged}` : ''}</span></div>
      <button className="primary wide" disabled={!marks.length || busy} onClick={() => void approve()}>Zatwierdź {marks.length}</button>
    </div>
  );
}
