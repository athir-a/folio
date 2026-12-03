import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getBookFile, type BookRecord } from '../../db/libraryDb';
import { chapterAt, openPdf, type OpenedPdf } from '../../pdf/pdf';
import { hashString } from '../../lib/random';
import { useLibrary } from '../../state/libraryStore';
import { InkVeil } from './InkVeil';

interface Props {
  book: BookRecord;
  /** The book's cover image. */
  cover?: string;
  /** Where the book's cover sits on the shelf, so the book can lift off it and back. */
  from: () => DOMRect | null;
  /** Hides (or shows again) the cover on the shelf while this book is out. */
  lift: (lifted: boolean) => void;
  onClose: () => void;
  /** Whether there's another book to switch to with the arrow keys. */
  canStep: boolean;
  /** Called once this book has slid away, to bring in the next (1) or previous (-1) book. */
  onStep: (dir: 1 | -1) => void;
  /** Set when this book arrives from a neighbour rather than from the shelf: the side it slides in from. */
  enter?: 1 | -1;
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const LIFT_EASE = 'cubic-bezier(.76,0,.18,1)';
const SWING = 'cubic-bezier(.62,0,.24,1)';
const TILT = 'rotate(-4.5deg)';
const PAPER = '#fbf6ea';

/** Switching books: the open book slides off to one side, and the next slides in, already open. */
const SLIDE_OUT = 380;
const SLIDE_IN = 640;
const SLIDE_EASE_OUT = 'cubic-bezier(.55,0,.75,.2)';
const SLIDE_EASE_IN = 'cubic-bezier(.16,.84,.24,1)';
/** Where a sliding book sits off to one side (`side` is -1 for the left, 1 for the right). */
const aside = (side: number) =>
  `perspective(1800px) translateX(${side * 46}vw) rotateY(${-side * 24}deg) scale(0.9)`;
const CENTRED = 'perspective(1800px) translateX(0vw) rotateY(0deg) scale(1)';

/** The same pages forming, sooner, for a book slid in from a neighbour. */
const T_SWITCH = { inkLeftAt: 300, inkRightAt: 440, ink: 950, barAt: 700 };

/** Timeline, in ms from the moment the book is selected. */
const T = {
  /** the book lifts off the shelf and comes forward */
  grow: 1050,
  /** its cover swings open, and the spread slides to the middle */
  swingAt: 780,
  swing: 900,
  /** ink forms the details page, then the page you stopped on */
  inkLeftAt: 1500,
  inkRightAt: 1720,
  ink: 1150,
  /** the progress bar fills */
  barAt: 2100,
};

function dateLabel(ms: number) {
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The transform that puts the closed book (laid out at `c`, shifted left by `shift`) over the shelf cover `r`. */
function onShelf(r: DOMRect | null, c: DOMRect, shift: number) {
  if (!r || !c.width) return 'scale(0.6)';
  const dx = r.left + r.width / 2 - (c.left + c.width / 2 - shift);
  const dy = r.top + r.height / 2 - (c.top + c.height / 2);
  return `translate(${dx}px, ${dy}px) scale(${r.width / c.width}, ${r.height / c.height}) ${TILT}`;
}

/**
 * A selected book. It lifts off the shelf and comes forward, its cover swings open, and
 * both pages form out of spreading ink: on the left, the book's details, your progress
 * and what to do with it; on the right, the page you stopped on.
 */
export function BookCard({ book, cover, from, lift, onClose, canStep, onStep, enter }: Props) {
  const stageEl = useRef<HTMLDivElement>(null);
  const spread = useRef<HTMLDivElement>(null);
  const closed = useRef<HTMLDivElement>(null);
  const leaf = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const leaving = useRef(false);
  const openBook = useLibrary((s) => s.openBook);
  const removeBook = useLibrary((s) => s.removeBook);
  const [confirm, setConfirm] = useState(false);
  const [chapter, setChapter] = useState<string>();
  const [rendered, setRendered] = useState(false);

  const page = Math.min(book.pageCount, Math.max(1, book.lastPage));
  const started = book.lastPage > 1;
  const pct = Math.round(((page - 1) / Math.max(1, book.pageCount - 1)) * 100);
  const seed = hashString(book.id);

  // ---------- the page you stopped on, and its chapter ----------
  useEffect(() => {
    let cancelled = false;
    let opened: OpenedPdf | null = null;
    (async () => {
      const blob = await getBookFile(book.id);
      if (!blob || cancelled) return;
      opened = await openPdf(await blob.arrayBuffer());
      if (cancelled) return;
      const doc = opened.doc;
      void chapterAt(doc, page).then((c) => !cancelled && setChapter(c));
      const p = await doc.getPage(page);
      const c = canvas.current;
      if (!c || cancelled) return;
      // layout size, not on-screen size: the book may still be mid-animation
      const holder = c.parentElement!;
      const base = p.getViewport({ scale: 1 });
      const fit = Math.min(holder.offsetWidth / base.width, holder.offsetHeight / base.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = p.getViewport({ scale: fit * dpr });
      c.width = Math.floor(viewport.width);
      c.height = Math.floor(viewport.height);
      c.style.width = `${Math.floor(viewport.width / dpr)}px`;
      c.style.height = `${Math.floor(viewport.height / dpr)}px`;
      await p.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport }).promise;
      if (!cancelled) setRendered(true);
    })().catch((err) => console.error(err));
    return () => {
      cancelled = true;
      void opened?.close();
    };
  }, [book.id, page]);

  // ---------- open ----------
  useLayoutEffect(() => {
    const sp = spread.current;
    const cl = closed.current;
    const cov = leaf.current;
    if (!sp || !cl || !cov) return;
    const instant = reduced();
    const ms = (n: number) => (instant ? 1 : n);
    const at = (n: number) => (instant ? 0 : n);

    if (enter) {
      // slid in from a neighbour: the book is already open and the backdrop already down
      lift(true);
      const hold = { duration: 0, fill: 'both' as const };
      cov.animate([{ transform: 'rotateY(-180deg)' }], hold);
      cov.querySelectorAll<HTMLElement>('.ob__shade').forEach((s, i) =>
        s.animate([{ opacity: i === 0 ? 0.5 : 0 }], hold),
      );
      stageEl.current?.animate([{ transform: aside(enter), opacity: 0 }, { transform: CENTRED, opacity: 1 }], {
        duration: ms(SLIDE_IN),
        easing: SLIDE_EASE_IN,
        fill: 'both',
      });
      bar.current?.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
        duration: ms(900),
        delay: at(T_SWITCH.barAt),
        easing: 'cubic-bezier(.2,.8,.2,1)',
        fill: 'both',
      });
      return;
    }

    // measured before anything moves: where the closed book ends up
    const c = cl.getBoundingClientRect();
    const shift = c.width / 2;
    const r = from();
    lift(true);

    backdrop.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms(600), easing: 'ease', fill: 'both' });

    // the closed book lifts off the shelf, straightening from its tilt, centred on screen
    cl.animate([{ transform: onShelf(r, c, shift) }, { transform: 'none' }], {
      duration: ms(T.grow),
      easing: LIFT_EASE,
      fill: 'both',
    });

    // then the cover swings open on its spine while the spread slides to the middle
    sp.animate([{ transform: `translateX(${-shift}px)` }, { transform: 'none' }], {
      duration: ms(T.swing),
      delay: at(T.swingAt),
      easing: SWING,
      fill: 'both',
    });
    cov.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-180deg)' }], {
      duration: ms(T.swing),
      delay: at(T.swingAt),
      easing: SWING,
      fill: 'both',
    });
    cov.querySelectorAll<HTMLElement>('.ob__shade').forEach((s, i) =>
      s.animate(i === 0 ? [{ opacity: 0 }, { opacity: 0.5 }] : [{ opacity: 0.5 }, { opacity: 0 }], {
        duration: ms(T.swing / 2),
        delay: at(T.swingAt + (i * T.swing) / 2),
        easing: 'linear',
        fill: 'both',
      }),
    );

    // once the details page has formed, the progress bar fills to where you are
    bar.current?.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
      duration: ms(1100),
      delay: at(T.barAt),
      easing: 'cubic-bezier(.2,.8,.2,1)',
      fill: 'both',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the shelf gets its cover back when the book is put away. A layout effect, so that when
  // switching books this runs before the next book hides its own cover.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => () => lift(false), []);

  // ---------- close: the cover swings shut and the book goes back onto the shelf ----------
  const close = (after?: () => void) => {
    const sp = spread.current;
    const cl = closed.current;
    const cov = leaf.current;
    if (leaving.current) return;
    leaving.current = true;
    const done = () => {
      onClose();
      after?.();
    };
    if (!sp || !cl || !cov || reduced()) return done();

    const SHUT = 650;
    const BACK = 650;
    const c = cl.getBoundingClientRect();
    const shift = c.width / 2;
    const r = from();
    // hold every final frame (fill: forwards) until the book is removed, so nothing flashes back
    sp.animate([{ transform: 'none' }, { transform: `translateX(${-shift}px)` }], {
      duration: SHUT,
      easing: SWING,
      fill: 'forwards',
    });
    cov.animate([{ transform: 'rotateY(-180deg)' }, { transform: 'rotateY(0deg)' }], {
      duration: SHUT,
      easing: SWING,
      fill: 'forwards',
    });
    cov.querySelectorAll<HTMLElement>('.ob__shade').forEach((s, i) =>
      s.animate(i === 1 ? [{ opacity: 0 }, { opacity: 0.5 }] : [{ opacity: 0.5 }, { opacity: 0 }], {
        duration: SHUT / 2,
        delay: i === 1 ? 0 : SHUT / 2,
        easing: 'linear',
        fill: 'forwards',
      }),
    );
    backdrop.current?.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 500,
      delay: SHUT - 100,
      easing: 'ease',
      fill: 'forwards',
    });
    const back = cl.animate([{ transform: 'none' }, { transform: onShelf(r, c, shift) }], {
      duration: BACK,
      delay: SHUT - 120,
      easing: LIFT_EASE,
      fill: 'forwards',
    });
    back.onfinish = done;
  };

  // the reader fades in over the book; the book is only put away once it's covered
  const read = () => {
    if (leaving.current) return;
    leaving.current = true;
    openBook(book.id);
    window.setTimeout(onClose, reduced() ? 0 : 450);
  };

  // ---------- switch: this book slides away, and the neighbour comes in from the other side ----------
  const step = (dir: 1 | -1) => {
    const st = stageEl.current;
    if (leaving.current || !canStep) return;
    leaving.current = true;
    if (!st || reduced()) return onStep(dir);
    st.animate([{ transform: CENTRED, opacity: 1 }, { transform: aside(-dir), opacity: 0 }], {
      duration: SLIDE_OUT,
      easing: SLIDE_EASE_OUT,
      fill: 'forwards',
    }).onfinish = () => onStep(dir);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        if ((e.target as HTMLElement).closest('input, textarea, [contenteditable]')) return;
        e.preventDefault();
        if (!e.repeat) step(e.key === 'ArrowRight' ? 1 : -1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label={book.title}>
      <div ref={backdrop} className="sheet__backdrop" onClick={() => close()} />
      <div ref={stageEl} className="sheet__stage">
        <div ref={spread} className="sheet__book">
          <div ref={closed} className="ob__closed">
            {/* the right page: the page you stopped on */}
            <button className="ob__page ob__page--right" onClick={read} tabIndex={-1} aria-hidden="true">
              <span className="ob__running">{chapter ?? '—'}</span>
              <span className="ob__sheet">
                <canvas ref={canvas} className={rendered ? 'is-ready' : ''} />
              </span>
              <span className="ob__foot">
                {book.title}
                <em>{page}</em>
              </span>
              <InkVeil
                paper={PAPER}
                delay={enter ? T_SWITCH.inkRightAt : T.inkRightAt}
                duration={enter ? T_SWITCH.ink : T.ink}
                seed={seed + 1}
                spine="left"
              />
            </button>

            <div ref={leaf} className="ob__leaf">
              <div className="ob__face ob__front" aria-hidden="true">
                {cover && <img src={cover} alt="" draggable={false} />}
                <span className="ob__shade" />
              </div>

              {/* the inside of the cover, the left page: the details, progress and actions */}
              <div className="ob__face ob__back">
                <div className="ob__plate">
                  <span className="ob__eyebrow">{book.author || 'Unknown author'}</span>
                  <h2 className="ob__title">{book.title}</h2>
                  <span className="ob__meta">
                    {book.pageCount} pages · added {dateLabel(book.addedAt)}
                    {chapter ? ` · ${chapter}` : ''}
                  </span>
                  <span className="ob__rule" aria-hidden="true" />
                  <div className="ob__progress">
                    <span className="ob__pct">{pct}%</span>
                    <span className="ob__pctlabel">
                      {started ? `read · page ${page} of ${book.pageCount}` : 'read'}
                    </span>
                  </div>
                  <div className="ob__bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                    <span ref={bar} style={{ width: `${Math.max(pct, 0)}%` }} />
                  </div>
                  <div className="ob__actions">
                    <button className="btn btn--primary" onClick={read} autoFocus>
                      {started ? `Continue from page ${page}` : 'Start reading'}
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
                <InkVeil
                  paper={PAPER}
                  delay={enter ? T_SWITCH.inkLeftAt : T.inkLeftAt}
                  duration={enter ? T_SWITCH.ink : T.ink}
                  seed={seed}
                  spine="right"
                />
                <span className="ob__shade" />
              </div>
            </div>
          </div>

          <button className="sheet__close" onClick={() => close()} aria-label="Close">
            ×
          </button>
        </div>
      </div>
    </div>
  );
}
