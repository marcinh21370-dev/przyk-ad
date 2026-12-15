/** SKN-10: sound, flash and vibration — called only after a committed write (DAN-2). */
export type Fb = 'ok' | 'warn' | 'error';

let ctx: AudioContext | undefined;
let seq = 0;
export const prefs = { sound: true, vibrate: true };

export function unlockAudio() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    /* no audio on this device */
  }
}

const TONES: Record<Fb, [number, number, number][]> = {
  ok: [[1760, 0, 0.07]],
  warn: [[880, 0, 0.12], [660, 0.17, 0.12]],
  error: [[196, 0, 0.45]],
};

export function feedback(kind: Fb) {
  if (prefs.sound && ctx) {
    for (const [f, start, dur] of TONES[kind]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = kind === 'error' ? 'square' : 'sine';
      o.frequency.value = f;
      g.gain.value = 0.2;
      o.connect(g).connect(ctx.destination);
      const t = ctx.currentTime + start;
      o.start(t);
      o.stop(t + dur);
    }
  }
  if (prefs.vibrate) navigator.vibrate?.(kind === 'ok' ? 40 : kind === 'warn' ? [80, 60, 80] : 350);
  const el = document.getElementById('flash');
  if (el) {
    el.className = '';
    void el.offsetWidth; // restart the animation
    el.className = `flash-${kind}`;
  }
  document.body.dataset.feedback = `${kind}:${++seq}`;
}
