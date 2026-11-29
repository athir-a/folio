import { useEffect, useRef } from 'react';
import { mulberry32 } from '../../lib/random';

interface Props {
  /** Paper colour the veil is painted in, matching the page under it. */
  paper: string;
  /** When the ink starts spreading, in ms after mount. */
  delay: number;
  /** How long each blot takes to spread. */
  duration: number;
  /** Seeds the blot shapes, so each book always forms the same way. */
  seed: number;
  /** Which edge the spine is on; the veil paints the same spine shading the page has. */
  spine: 'left' | 'right';
}

/** Blot centres (as fractions of the page) and their stagger, in ms. */
const BLOTS: [number, number, number][] = [
  [0.32, 0.37, 0],
  [0.72, 0.67, 120],
  [0.53, 0.13, 220],
  [0.19, 0.84, 300],
  [0.84, 0.28, 360],
  [0.55, 0.96, 420],
  [0.49, 0.52, 180],
];

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A sheet of blank paper over a page that ink eats through: ragged blots spread from a
 * few points and merge until the page beneath has fully formed, as if it were being
 * printed while you watch. Removes itself when done.
 */
export function InkVeil({ paper, delay, duration, seed, spine }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    if (reduced()) {
      c.style.display = 'none';
      return;
    }
    const rand = mulberry32(seed);
    // each blot's edge wobbles by a few overlapping waves, so no two look alike
    const shapes = BLOTS.map(([x, y, stagger]) => ({
      x: x + (rand() - 0.5) * 0.12,
      y: y + (rand() - 0.5) * 0.08,
      stagger,
      waves: [3, 5, 8, 13, 21].map((k, i) => ({
        k,
        phase: rand() * Math.PI * 2,
        amp: [0.16, 0.1, 0.07, 0.05, 0.03][i],
      })),
    }));

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = 0;
    let h = 0;
    const size = () => {
      w = c.offsetWidth;
      h = c.offsetHeight;
      c.width = Math.max(1, Math.round(w * dpr));
      c.height = Math.max(1, Math.round(h * dpr));
    };
    size();
    const ctx = c.getContext('2d')!;
    // the blots only meet and clear the whole page together, near the end of the spread
    const reach = 0.62;

    const start = performance.now() + delay;
    let raf = 0;
    const draw = (now: number) => {
      const t = now - start;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = paper;
      ctx.fillRect(0, 0, w, h);
      // the page's shading by the spine, so the blank paper matches the page exactly
      const g = spine === 'left' ? ctx.createLinearGradient(0, 0, w, 0) : ctx.createLinearGradient(w, 0, 0, 0);
      g.addColorStop(0, 'rgba(60,40,20,0.22)');
      g.addColorStop(0.07, 'rgba(60,40,20,0.06)');
      g.addColorStop(0.16, 'rgba(60,40,20,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'destination-out';
      // blots punch fully through the paper (a solid fill, not the shading gradient above)
      ctx.fillStyle = '#000';
      ctx.filter = 'blur(1.2px)';
      let finished = true;
      for (const s of shapes) {
        const p = Math.min(1, Math.max(0, (t - s.stagger) / duration));
        if (p < 1) finished = false;
        if (p <= 0) continue;
        // a gentle ease-in-out, so the page visibly forms rather than popping in
        const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
        const R = reach * e * Math.max(w, h);
        ctx.beginPath();
        for (let i = 0; i <= 72; i++) {
          const a = (i / 72) * Math.PI * 2;
          let wobble = 1;
          for (const wv of s.waves) wobble += wv.amp * Math.sin(wv.k * a + wv.phase);
          const r = R * wobble;
          const px = s.x * w + Math.cos(a) * r;
          const py = s.y * h + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.fill();
      }
      ctx.filter = 'none';
      if (finished) c.style.display = 'none';
      else raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [paper, delay, duration, seed, spine]);

  return <canvas ref={ref} className="ink-veil" aria-hidden="true" />;
}
