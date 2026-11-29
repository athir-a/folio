import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getBookFile, type BookRecord } from '../../db/libraryDb';
import { chapterAt, openPdf, type OpenedPdf } from '../../pdf/pdf';
import { useLibrary } from '../../state/libraryStore';

interface Props {
  book: BookRecord;
  /** The book's cover image. */
  cover?: string;
  /** Where the book's cover sits on the shelf, so the book can fly out of it and back. */
  from: () => DOMRect | null;
  onClose: () => void;
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const FLY = 'cubic-bezier(.22,.9,.24,1)';
const SWING = 'cubic-bezier(.62,0,.24,1)';
const RISE = 'cubic-bezier(.2,.8,.2,1)';

/** Transform that puts the closed book (the right-hand page) over the cover on the shelf. */
function onShelf(page: DOMRect, cover: DOMRect | null) {
  if (!cover) return 'translate(0px, 40px) scale(0.6)';
  const dx = cover.left + cover.width / 2 - (page.left + page.width / 2);
  const dy = cover.top + cover.height / 2 - (page.top + page.height / 2);
  return `translate(${dx}px, ${dy}px) rotate(-4.5deg) scale(${cover.width / page.width}, ${cover.height / page.height})`;
}

/**
 * A selected book opens like a real one: it flies off the shelf to the middle of the
 * screen, then its cover swings open on the spine. The left page is a bookplate (title,
 * author, progress and actions); the right page is the page you stopped on, headed by
 * its chapter.
 */
export function OpenBook({ book, cover, from, onClose }: Props) {
  const closed = useRef<HTMLDivElement>(null);
  const leaf = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const busy = useRef(false);
  const openBook = useLibrary((s) => s.openBook);
  const removeBook = useLibrary((s) => s.removeBook);
  const [confirm, setConfirm] = useState(false);
  const [chapter, setChapter] = useState<string>();
  const [rendered, setRendered] = useState(false);

  const page = Math.min(book.pageCount, Math.max(1, book.lastPage));
  const started = book.lastPage > 1;
  const pct = Math.round(((page - 1) / Math.max(1, book.pageCount - 1)) * 100);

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
      // layout size, not the on-screen size: the book may still be mid-flight and scaled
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

  // ---------- open: fly off the shelf, then swing the cover open ----------
  useLayoutEffect(() => {
    const box = closed.current;
    const cover = leaf.current;
    const el = root.current;
    if (!box || !cover || !el) return;
    const instant = reduced();
    const ms = (n: number) => (instant ? 1 : n);
    busy.current = true;

    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms(450), easing: 'ease-out', fill: 'both' });
    box.animate([{ transform: onShelf(box.getBoundingClientRect(), from()) }, { transform: 'none' }], {
      duration: ms(750),
      easing: FLY,
      fill: 'both',
    });
    const swing = cover.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-180deg)' }], {
      duration: ms(1100),
      delay: ms(700),
      easing: SWING,
      fill: 'both',
    });
    // light falls across the cover as it turns: it darkens towards the edge-on point
    cover.querySelectorAll<HTMLElement>('.ob__shade').forEach((s, i) =>
      s.animate(i === 0 ? [{ opacity: 0 }, { opacity: 0.5 }] : [{ opacity: 0.5 }, { opacity: 0 }], {
        duration: ms(550),
        delay: ms(700 + i * 550),
        easing: 'linear',
        fill: 'both',
      }),
    );
    el.querySelectorAll<HTMLElement>('.m__in').forEach((line, i) =>
      line.animate([{ transform: 'translateY(110%)' }, { transform: 'translateY(0)' }], {
        duration: ms(800),
        delay: ms(1350 + i * 70),
        easing: RISE,
        fill: 'both',
      }),
    );
    swing.onfinish = () => (busy.current = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- close: swing shut, then fly back to the shelf ----------
  const close = (after?: () => void) => {
    const box = closed.current;
    const cover = leaf.current;
    const el = root.current;
    if (busy.current && !after) return;
    busy.current = true;
    const done = () => {
      onClose();
      after?.();
    };
    if (!box || !cover || !el || reduced()) return done();
    cover.getAnimations().forEach((a) => a.cancel());
    box.getAnimations().forEach((a) => a.cancel());
    cover.animate([{ transform: 'rotateY(-180deg)' }, { transform: 'rotateY(0deg)' }], {
      duration: 750,
      easing: SWING,
      fill: 'both',
    });
    const back = box.animate([{ transform: 'none' }, { transform: onShelf(box.getBoundingClientRect(), from()) }], {
      duration: 600,
      delay: 650,
      easing: 'cubic-bezier(.5,0,.75,0)',
      fill: 'both',
    });
    el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, delay: 950, fill: 'forwards' });
    back.onfinish = done;
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'Enter' && !(e.target as HTMLElement).closest('button')) read();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // the reader opens underneath the book and the book fades off it, so the bright
  // scene never flashes through between the two
  const read = () => {
    if (busy.current) return;
    busy.current = true;
    openBook(book.id);
    // the reader is drawn underneath; once it's in, the book fades away to reveal it
    root.current?.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: reduced() ? 1 : 220,
      delay: reduced() ? 0 : 260,
      fill: 'forwards',
    });
    window.setTimeout(onClose, reduced() ? 0 : 500);
  };

  // rendered at the top of the page, above the grass in front of the slab
  return createPortal(
    <div ref={root} className="ob" role="dialog" aria-modal="true" aria-label={book.title}>
      <div className="ob__backdrop" onClick={() => close()} />
      <div className="ob__book">
        <div ref={closed} className="ob__closed">
          {/* the page you stopped on, revealed as the cover swings open */}
          <button className="ob__page ob__page--right" onClick={read} aria-label={`Continue reading at page ${page}`}>
            <span className="ob__running">{chapter ?? '—'}</span>
            <span className="ob__sheet">
              <canvas ref={canvas} className={rendered ? 'is-ready' : ''} />
            </span>
            <span className="ob__foot">
              {book.title}
              {book.author ? ` · ${book.author}` : ''}
              <em>{page}</em>
            </span>
          </button>

          {/* the cover: its front is the book's cover, its back is the bookplate page */}
          <div ref={leaf} className="ob__leaf">
            <div className="ob__face ob__front">
              {cover && <img src={cover} alt="" draggable={false} />}
              <span className="ob__shade" />
            </div>
            <div className="ob__face ob__back">
              <div className="ob__plate">
                <div className="m">
                  <div className="m__in ob__eyebrow">From the library of</div>
                </div>
                <h2 className="m ob__title">
                  <div className="m__in">{book.title}</div>
                </h2>
                <div className="m">
                  <div className="m__in ob__author">{book.author || 'Unknown author'}</div>
                </div>
                <div className="m ob__progress">
                  <div className="m__in">
                    {started ? `Page ${page} of ${book.pageCount}` : `${book.pageCount} pages`}
                    {chapter ? ` · ${chapter}` : ''}
                    <span className="ob__bar">
                      <span style={{ width: `${pct}%` }} />
                    </span>
                  </div>
                </div>
                <div className="m m--pad">
                  <div className="m__in ob__actions">
                    <button className="btn btn--primary" onClick={read} autoFocus>
                      {started ? `Continue reading` : 'Start reading'}
                    </button>
                    {confirm ? (
                      <button
                        className="ob__link ob__link--danger"
                        onClick={() => close(() => void removeBook(book.id))}
                      >
                        Yes, remove it
                      </button>
                    ) : (
                      <button className="ob__link" onClick={() => setConfirm(true)}>
                        Remove from shelf
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <span className="ob__shade" />
            </div>
          </div>
        </div>
      </div>
      <button className="ob__close" onClick={() => close()} aria-label="Close book">
        ×
      </button>
    </div>,
    document.body,
  );
}
