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
  /** Where the book's cover sits on the shelf, so the card can grow out of it and back. */
  from: () => DOMRect | null;
  onClose: () => void;
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const SHEET_EASE = 'cubic-bezier(.76,0,.18,1)';
const TEXT_EASE = 'cubic-bezier(.2,.8,.2,1)';
const SWING = 'cubic-bezier(.62,0,.24,1)';
const TILT = 'rotate(-4.5deg)';
const PAPER = '#fbf6ea';

/** Timeline, in ms from the moment the book is selected. */
const T = {
  /** the card grows out of the cover on the shelf */
  grow: 1050,
  /** the little book's cover swings open */
  swingAt: 780,
  swing: 900,
  /** ink forms the bookplate, then the page you stopped on */
  inkLeftAt: 1500,
  inkRightAt: 1720,
  ink: 1150,
  /** the progress bar fills */
  barAt: 1300,
};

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
 * A selected book's card. The frosted card grows out of the turned cover, its foot
 * tucked behind the grass. In it, a small copy of the book swings open and its pages
 * form out of spreading ink (the bookplate, then the page you stopped on), while the
 * details rise into place beside it in large type.
 */
export function BookCard({ book, cover, from, onClose }: Props) {
  const sheet = useRef<HTMLDivElement>(null);
  const leaf = useRef<HTMLDivElement>(null);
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
      // layout size, not on-screen size: the card may still be mid-animation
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
    const el = sheet.current;
    const cov = leaf.current;
    if (!el || !cov) return;
    const instant = reduced();
    const ms = (n: number) => (instant ? 1 : n);
    const at = (n: number) => (instant ? 0 : n);

    // the card grows out of the cover, straightening from its tilt
    const r = from();
    if (r) el.style.transformOrigin = `${r.left + r.width / 2}px ${r.top + r.height / 2}px`;
    const grow = el.animate(
      [
        { clipPath: insetFor(r), transform: TILT },
        { clipPath: 'inset(0px 0px 0px 0px round 0px)', transform: 'rotate(0deg)' },
      ],
      { duration: ms(T.grow), easing: SHEET_EASE, fill: 'both' },
    );
    // the end state is "no clip, no rotation"; dropping it lets the frosted glass blur again
    grow.onfinish = () => grow.cancel();

    // the little book's cover swings open on its spine, shading as it turns edge-on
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

    // the details rise out of their masks, one line after another
    el.querySelectorAll<HTMLElement>('.sheet__info .m__in').forEach((line, i) =>
      line.animate([{ transform: 'translateY(110%)' }, { transform: 'translateY(0)' }], {
        duration: ms(900),
        delay: at(620 + i * 75),
        easing: TEXT_EASE,
        fill: 'both',
      }),
    );

    // and the progress bar fills to where you are
    bar.current?.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
      duration: ms(1100),
      delay: at(T.barAt),
      easing: TEXT_EASE,
      fill: 'both',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- close: the card shrinks back into the cover ----------
  const close = (after?: () => void) => {
    const el = sheet.current;
    if (leaving.current) return;
    leaving.current = true;
    const done = () => {
      onClose();
      after?.();
    };
    if (!el || reduced()) return done();
    const r = from();
    if (r) el.style.transformOrigin = `${r.left + r.width / 2}px ${r.top + r.height / 2}px`;
    // hold the final frame (fill: forwards) until the card is removed, so nothing flashes back
    const anim = el.animate(
      [
        { clipPath: 'inset(0px 0px 0px 0px round 0px)', transform: 'rotate(0deg)' },
        { clipPath: insetFor(r), transform: TILT },
      ],
      { duration: 850, easing: SHEET_EASE, fill: 'forwards' },
    );
    anim.onfinish = done;
  };

  // the reader fades in over the card; the card is only put away once it's covered
  const read = () => {
    if (leaving.current) return;
    leaving.current = true;
    openBook(book.id);
    window.setTimeout(onClose, reduced() ? 0 : 450);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div ref={sheet} className="sheet" role="dialog" aria-modal="true" aria-label={book.title}>
      <div className="sheet__backdrop" onClick={() => close()} />
      <div className="sheet__card glass">
        {/* a small copy of the book, opening */}
        <div className="sheet__book" aria-hidden="true">
          <div className="ob__closed">
            <button className="ob__page ob__page--right" onClick={read} tabIndex={-1}>
              <span className="ob__running">{chapter ?? '—'}</span>
              <span className="ob__sheet">
                <canvas ref={canvas} className={rendered ? 'is-ready' : ''} />
              </span>
              <span className="ob__foot">
                {book.title}
                <em>{page}</em>
              </span>
              <InkVeil paper={PAPER} delay={T.inkRightAt} duration={T.ink} seed={seed + 1} spine="left" />
            </button>
            <div ref={leaf} className="ob__leaf">
              <div className="ob__face ob__front">
                {cover && <img src={cover} alt="" draggable={false} />}
                <span className="ob__shade" />
              </div>
              <div className="ob__face ob__back">
                <div className="ob__plate">
                  <span className="ob__eyebrow">From the library of</span>
                  <span className="ob__title">{book.title}</span>
                  <span className="ob__author">{book.author || 'Unknown author'}</span>
                </div>
                <InkVeil paper={PAPER} delay={T.inkLeftAt} duration={T.ink} seed={seed} spine="right" />
                <span className="ob__shade" />
              </div>
            </div>
          </div>
        </div>

        {/* the details, in large type */}
        <div className="sheet__info">
          <div className="m lbl">
            <div className="m__in">{book.author || 'Unknown author'}</div>
          </div>
          <h2 className="m sheet__title">
            <div className="m__in">{book.title}</div>
          </h2>
          <div className="m sheet__meta">
            <div className="m__in">
              {book.pageCount} pages · added {dateLabel(book.addedAt)}
              {chapter ? ` · ${chapter}` : ''}
            </div>
          </div>
          <div className="m sheet__progress">
            <div className="m__in">
              <span className="sheet__pct">{pct}%</span>
              <span className="sheet__pctlabel">{started ? `read · page ${page} of ${book.pageCount}` : 'read'}</span>
            </div>
          </div>
          <div className="sheet__bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <span ref={bar} style={{ width: `${Math.max(pct, 0)}%` }} />
          </div>
          <div className="m m--pad">
            <div className="m__in sheet__actions">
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
        </div>
        <button className="sheet__close" onClick={() => close()} aria-label="Close">
          ×
        </button>
      </div>
    </div>
  );
}
