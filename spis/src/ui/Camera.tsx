import { useEffect, useRef, useState, type ReactNode } from 'react';
import { getDetector, type Detected } from '../camera';

const IDLE_MS = 30_000;
const REPEAT_MS = 2_000;

/**
 * SKN-1: camera on demand, off after 30 s without a read or a touch (battery). Torch when available (SKN-10).
 * `onFrame` (XR-2): every frame's codes with their boxes instead of single reads; `overlay` is drawn over the picture.
 */
export function Camera({ onDetect, onFrame, overlay, onClose }: {
  onDetect?: (raw: string, format: string) => void;
  onFrame?: (codes: Detected[], w: number, h: number) => void;
  overlay?: ReactNode;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState('Uruchamianie kamery…');
  const [torch, setTorch] = useState<boolean | null>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const active = useRef(Date.now());
  const cb = useRef(onDetect);
  cb.current = onDetect;
  const frame = useRef(onFrame);
  frame.current = onFrame;

  useEffect(() => {
    let stop = false;
    let stream: MediaStream | null = null;
    const seen = new Map<string, number>();
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (stop) return;
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        track.current = stream.getVideoTracks()[0];
        const caps = (track.current.getCapabilities?.() ?? {}) as { torch?: boolean };
        if (caps.torch) setTorch(false);
        const det = await getDetector();
        setStatus(`Kamera: ${det.engine}`);
        while (!stop) {
          if (Date.now() - active.current > IDLE_MS) {
            onClose();
            return;
          }
          if (v.readyState >= 2) {
            const codes = await det.detect(v).catch(() => []);
            if (codes.length) active.current = Date.now();
            if (frame.current) frame.current(codes, v.videoWidth, v.videoHeight);
            else for (const b of codes) {
              const t = seen.get(b.rawValue) ?? 0;
              if (Date.now() - t > REPEAT_MS) cb.current?.(b.rawValue, b.format);
              seen.set(b.rawValue, Date.now());
            }
          }
          await new Promise((r) => setTimeout(r, 120));
        }
      } catch (e) {
        setStatus(`Kamera niedostępna: ${(e as Error).message}`);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onClose]);

  const toggleTorch = async () => {
    const on = !torch;
    await track.current?.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).catch(() => undefined);
    setTorch(on);
  };

  return (
    <div className={`camera ${onFrame ? 'vision' : ''}`} onPointerDown={() => (active.current = Date.now())}>
      <div className="cam-view">
        <video ref={video} playsInline muted aria-label="Podgląd kamery" />
        {overlay}
      </div>
      <div className="camera-bar">
        <span className="muted small">{status}</span>
        {torch !== null && <button className="plain" onClick={toggleTorch}>{torch ? 'Latarka: wł.' : 'Latarka'}</button>}
        <button className="plain" onClick={onClose}>Zamknij kamerę</button>
      </div>
    </div>
  );
}
