import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { BookRecord } from '../../db/libraryDb';
import { useLibrary } from '../../state/libraryStore';

interface Props {
  book: BookRecord;
  /** The book's cover, shown as the poster. */
  cover?: string;
  /** Where the book's cover sits on screen, so the sheet can grow out of it. */
  from: () => DOMRect | null;
  onClose: () => void;
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const SHEET_EASE = 'cubic-bezier(.76,0,.18,1)';
const TEXT_EASE = 'cubic-bezier(.2,.8,.2,1)';
const TILT = 'rotate(-4.5deg)';

/** Ink blots that spread to reveal the poster: centre and delay (ms). */
const BLOBS: [number, number, number][] = [
  [201, 330, 0],
  [456, 600, 120],
  [336, 120, 220],
  [121, 760, 300],
  [537, 250, 360],
  [349, 860, 420],
  [309, 470, 180],
];

function dateLabel(ms: number) {
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The clip that matches the cover's rectangle on screen. */
function insetFor(r: DOMRect | null) {
  if (!r) return 'inset(50% 50% 50% 50% round 3px)';
  const top = Math.max(0, r.top);
  const left = Math.max(0, r.left);
  const right = Math.max(0, innerWidth - r.right);
  const bottom = Math.max(0, innerHeight - r.bottom);
  return `inset(${top}px ${right}px ${bottom}px ${left}px round 3px)`;
}

/**
 * Details for one book. The sheet grows out of the turned cover, straightening from
 * its tilt; each line of text rises out of its own mask, and the poster bleeds in
 * like ink blots spreading on paper.
 */
export function BookSheet({ book, cover, from, onClose }: Props) {
  const sheet = useRef<HTMLDivElement>(null);
  const blobs = useRef<(SVGCircleElement | null)[]>([]);
  const closing = useRef(false);
  const openBook = useLibrary((s) => s.openBook);
  const removeBook = useLibrary((s) => s.removeBook);
  const [confirm, setConfirm] = useState(false);
  const uid = useId().replace(/:/g, '');

  const pct = Math.round(((book.lastPage - 1) / Math.max(1, book.pageCount - 1)) * 100);
  const started = book.lastPage > 1;

  // ---------- open: sheet grows from the cover, text rises, ink spreads ----------
  useLayoutEffect(() => {
    const el = sheet.current;
    if (!el) return;
    const instant = reduced();
    const r = from();
    if (r) el.style.transformOrigin = `${r.left + r.width / 2}px ${r.top + r.height / 2}px`;
    const grow = el.animate(
      [
        { clipPath: insetFor(r), transform: TILT },
        { clipPath: 'inset(0px 0px 0px 0px round 0px)', transform: 'rotate(0deg)' },
      ],
      { duration: instant ? 1 : 1050, easing: SHEET_EASE, fill: 'both' },
    );
    // the end state is "no clip, no rotation"; dropping it lets the card's frosted glass
    // blur the scene again (a clip on an ancestor would cut the blur off from it)
    grow.onfinish = () => grow.cancel();
    el.querySelectorAll<HTMLElement>('.m__in').forEach((line, i) =>
      line.animate([{ transform: 'translateY(110%)' }, { transform: 'translateY(0)' }], {
        duration: instant ? 1 : 900,
        delay: instant ? 0 : 620 + i * 75,
        easing: TEXT_EASE,
        fill: 'both',
      }),
    );

    // the ink: each blot grows 0 -> 720 over 1250ms after its own delay, from 520ms in
    const start = performance.now() - (instant ? 5000 : 0);
    let raf = 0;
    const tick = (now: number) => {
      const t = now - start - 520;
      BLOBS.forEach(([, , delay], i) => {
        const p = Math.min(1, Math.max(0, (t - delay) / 1250));
        blobs.current[i]?.setAttribute('r', String(720 * (1 - (1 - p) ** 3)));
      });
      if (now - start < 2400 + 520) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- close: the sheet shrinks back into the cover ----------
  const close = (after?: () => void) => {
    const el = sheet.current;
    if (closing.current) return;
    closing.current = true;
    const done = () => {
      el?.getAnimations({ subtree: true }).forEach((a) => a.cancel());
      onClose();
      after?.();
    };
    if (!el || reduced()) return done();
    const r = from();
    if (r) el.style.transformOrigin = `${r.left + r.width / 2}px ${r.top + r.height / 2}px`;
    const anim = el.animate(
      [
        { clipPath: 'inset(0px 0px 0px 0px round 0px)', transform: 'rotate(0deg)' },
        { clipPath: insetFor(r), transform: TILT },
      ],
      { duration: 850, easing: SHEET_EASE, fill: 'forwards' },
    );
    anim.onfinish = done;
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const read = () => {
    onClose();
    openBook(book.id);
  };

  return (
    <div ref={sheet} className="sheet" role="dialog" aria-modal="true" aria-label={book.title}>
      <div className="sheet__backdrop" onClick={() => close()} />
      <div className="sheet__card glass">
        <div className="sheet__art">
          <svg className="sheet__poster" viewBox="0 0 636 900" aria-hidden="true">
            <defs>
              <filter id={`ink-${uid}`} x="-50%" y="-50%" width="200%" height="200%">
                <feTurbulence type="fractalNoise" baseFrequency="0.011" numOctaves={3} seed={7} />
                <feDisplacementMap in="SourceGraphic" scale={120} xChannelSelector="R" yChannelSelector="G" />
              </filter>
              <mask id={`mask-${uid}`} maskUnits="userSpaceOnUse" x={-200} y={-200} width={1036} height={1300}>
                <g filter={`url(#ink-${uid})`}>
                  {BLOBS.map(([cx, cy], i) => (
                    <circle
                      key={i}
                      ref={(c) => {
                        blobs.current[i] = c;
                      }}
                      cx={cx}
                      cy={cy}
                      r={0}
                      fill="#fff"
                    />
                  ))}
                </g>
              </mask>
              <clipPath id={`clip-${uid}`}>
                <rect width={636} height={900} />
              </clipPath>
            </defs>
            <g clipPath={`url(#clip-${uid})`}>
              <g mask={`url(#mask-${uid})`}>
                {cover && <image href={cover} width={636} height={900} preserveAspectRatio="xMidYMid slice" />}
              </g>
            </g>
          </svg>
        </div>
        <div className="sheet__info">
          <div className="m lbl">
            <div className="m__in">{book.author || 'Unknown author'}</div>
          </div>
          <h2 className="m sheet__title">
            <div className="m__in">{book.title}</div>
          </h2>
          <div className="m sheet__meta">
            <div className="m__in">
              {book.pageCount} pages · added {dateLabel(book.addedAt)} · {pct}% read
            </div>
          </div>
          <div className="m sheet__barwrap">
            <div className="m__in sheet__bar">
              <div style={{ width: `${pct}%` }} />
            </div>
          </div>
          <div className="m m--pad">
            <div className="m__in sheet__actions">
              <button className="btn btn--primary" onClick={read} autoFocus>
                {started ? `Continue from page ${book.lastPage}` : 'Read'}
              </button>
              {confirm ? (
                <button className="btn btn--danger" onClick={() => close(() => void removeBook(book.id))}>
                  Yes, remove it
                </button>
              ) : (
                <button className="btn btn--ghost" onClick={() => setConfirm(true)}>
                  Remove from shelf
                </button>
              )}
            </div>
          </div>
        </div>
        <button className="sheet__close" onClick={() => close()} aria-label="Close">
          ×
        </button>
      </div>
    </div>
  );
}
