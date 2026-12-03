import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BookRecord } from '../../db/libraryDb';
import { useLibrary } from '../../state/libraryStore';
import { SettingsButtons } from '../common/SettingsButtons';
import { AddBookButton } from './AddBookButton';
import { BookCard } from './BookCard';
import { Carousel, type CursorState } from './carousel';
import { Cursor } from './Cursor';
import { fallbackCover, spineImage } from './spineArt';

const TABS = [
  { label: 'All', from: '', to: '' },
  { label: 'A–E', from: 'A', to: 'E' },
  { label: 'F–J', from: 'F', to: 'J' },
  { label: 'K–O', from: 'K', to: 'O' },
  { label: 'P–T', from: 'P', to: 'T' },
  { label: 'U–Z', from: 'U', to: 'Z' },
];

const initial = (b: BookRecord) => {
  const c = b.title.trim().charAt(0).toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : '';
};

function tabFor(b: BookRecord | undefined) {
  if (!b) return 0;
  const c = initial(b);
  const i = TABS.findIndex((t) => t.from && c >= t.from && c <= t.to);
  return i < 0 ? 0 : i;
}

function progressLine(b: BookRecord) {
  const pages = `${b.pageCount} ${b.pageCount === 1 ? 'page' : 'pages'}`;
  return b.lastPage > 1 ? `${pages} · page ${b.lastPage}` : `${pages} · not started`;
}

export function Library() {
  const loaded = useLibrary((s) => s.loaded);
  const rawBooks = useLibrary((s) => s.books);
  const coverUrls = useLibrary((s) => s.coverUrls);
  const entering = useLibrary((s) => s.entering);
  const reading = useLibrary((s) => s.readerOpen);
  const land = useLibrary((s) => s.land);
  const finishEnter = useLibrary((s) => s.finishEnter);

  const books = useMemo(
    () => [...rawBooks].sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })),
    [rawBooks],
  );

  const stage = useRef<HTMLDivElement>(null);
  const carousel = useRef<Carousel | null>(null);
  const [active, setActive] = useState(0);
  const [dir, setDir] = useState(1);
  const [cursor, setCursor] = useState<CursorState>('');
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  /** When the open book was switched to with the arrow keys: the side it slides in from. */
  const [sheetEnter, setSheetEnter] = useState<1 | -1 | undefined>();
  /** Spine art per book (plus a typeset cover when the PDF had none), and the render it came from. */
  const [art, setArt] = useState<Record<string, { spine: string; fallback?: string; src: string }>>({});
  /** The new book whose turn it is: it has a slot on the shelf and is about to fall into it. */
  const [dropping, setDropping] = useState<string | null>(null);
  /** Whether that book has started falling. */
  const [falling, setFalling] = useState(false);

  /**
   * The books actually standing on the slab. A new book only joins once its art is drawn
   * and its turn comes, so the shelf never shows gaps for waiting books or blank boxes.
   */
  const shelf = useMemo(
    () => books.filter((b) => art[b.id] && (!entering[b.id] || b.id === dropping)),
    [books, art, entering, dropping],
  );

  // the carousel's callbacks outlive renders, so they read the latest shelf from a ref
  const shelfRef = useRef(shelf);
  shelfRef.current = shelf;

  // ---------- carousel lifecycle ----------
  useEffect(() => {
    if (!stage.current) return;
    const c = new Carousel(stage.current, {
      onActive: (i, d) => {
        setActive(i);
        setDir(d);
      },
      onOpen: (i) => {
        setSheetEnter(undefined);
        setSheetFor(shelfRef.current[i]?.id ?? null);
      },
      onCursor: setCursor,
      onLoop: () => undefined,
    });
    carousel.current = c;
    return () => {
      c.destroy();
      carousel.current = null;
    };
  }, []);

  // ---------- art ----------
  useEffect(() => {
    let live = true;
    for (const b of books) {
      const src = coverUrls[b.id] ?? '';
      if (art[b.id]?.src === src) continue;
      void Promise.all([spineImage(b, src || undefined), src ? undefined : fallbackCover(b)]).then(
        ([spine, fallback]) => live && setArt((a) => ({ ...a, [b.id]: { spine, fallback, src } })),
      );
    }
    return () => {
      live = false;
    };
  }, [books, coverUrls, art]);

  useEffect(() => {
    // on first load, wait until every shelved book has its art so the shelf appears whole
    if (books.some((b) => !entering[b.id] && !art[b.id])) return;
    carousel.current?.setBooks(
      shelf.map((b) => ({
        id: b.id,
        spine: art[b.id]?.spine ?? null,
        cover: coverUrls[b.id] ?? art[b.id]?.fallback ?? null,
        hidden: b.id === dropping && !falling,
      })),
    );
  }, [shelf, books, art, coverUrls, entering, dropping, falling, loaded]);

  // ---------- new books drop onto the slab, one at a time ----------
  // refs guard the queue, so re-renders mid-drop never cancel or repeat a fall
  const inFlight = useRef<string | null>(null);
  const started = useRef<string | null>(null);

  // pick the next waiting book whose art is ready; this gives it a slot on the shelf
  useEffect(() => {
    if (inFlight.current || !carousel.current) return;
    const next = books.find((b) => entering[b.id] && art[b.id]);
    if (!next) return;
    inFlight.current = next.id;
    setDropping(next.id);
  }, [books, entering, art, dropping]);

  // once its slot exists, glide to it while the neighbours part, then let it fall in
  useEffect(() => {
    const c = carousel.current;
    if (!c || !dropping || started.current === dropping) return;
    const index = shelf.findIndex((b) => b.id === dropping);
    if (index < 0) return;
    started.current = dropping;
    const id = dropping;
    c.goTo(index);
    window.setTimeout(() => {
      setFalling(true);
      void c.drop(id).then(() => {
        land(id);
        finishEnter(id);
        inFlight.current = null;
        setFalling(false);
        setDropping(null);
      });
    }, 520);
  }, [shelf, dropping, land, finishEnter]);

  // ---------- the sheet stops the cover tilting and the shelf from moving ----------
  useEffect(() => {
    carousel.current?.setSheetOpen(!!sheetFor);
  }, [sheetFor]);

  // ---------- pause the frame loop while reading ----------
  useEffect(() => {
    carousel.current?.setPaused(reading);
  }, [reading]);

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (reading || sheetFor) return;
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, [contenteditable]')) return;
      if (e.key === 'ArrowRight') carousel.current?.step(1);
      else if (e.key === 'ArrowLeft') carousel.current?.step(-1);
      else if (e.key === 'Enter' && shelf[active] && !t.closest('button')) {
        setSheetEnter(undefined);
        setSheetFor(shelf[active].id);
      }
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reading, sheetFor, shelf, active]);

  // ---------- tabs ----------
  const activeBook = shelf[active];
  const tab = tabFor(activeBook);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [ind, setInd] = useState({ x: 0, w: 0 });
  useLayoutEffect(() => {
    const place = () => {
      const el = tabRefs.current[tab];
      if (el) setInd({ x: el.offsetLeft, w: el.offsetWidth });
    };
    place();
    addEventListener('resize', place);
    return () => removeEventListener('resize', place);
  }, [tab, loaded]);

  const jump = (i: number) => {
    const t = TABS[i];
    const index = t.from ? shelf.findIndex((b) => initial(b) >= t.from && initial(b) <= t.to) : 0;
    if (index >= 0) carousel.current?.goTo(index);
  };

  const empty = loaded && books.length === 0;
  const sheetBook = books.find((b) => b.id === sheetFor);

  /** Swaps the open book for its neighbour on the shelf, wrapping round at the ends. */
  const stepSheet = (dir: 1 | -1) => {
    const N = shelf.length;
    const i = shelf.findIndex((b) => b.id === sheetFor);
    if (N < 2 || i < 0) return;
    const next = (i + dir + N) % N;
    // the shelf behind follows, so closing puts the book back in its own slot
    carousel.current?.goTo(next);
    setSheetEnter(dir);
    setSheetFor(shelf[next].id);
  };

  return (
    <div className={`library ${reading ? 'library--hidden' : ''}`}>
      <header className="topbar">
        <AddBookButton />
        <div className="brand">
          <span className="brand__name">Folio</span>
          <span className="brand__sub">your library</span>
        </div>
        <SettingsButtons />
      </header>

      {books.length > 0 && (
        <nav className="tabs glass" aria-label="Browse by title">
          {TABS.map((t, i) => {
            const has = !t.from || shelf.some((b) => initial(b) >= t.from && initial(b) <= t.to);
            return (
              <button
                key={t.label}
                ref={(el) => {
                  tabRefs.current[i] = el;
                }}
                className={`tabs__tab ${i === tab ? 'is-on' : ''}`}
                disabled={!has}
                onClick={() => jump(i)}
              >
                {t.label}
              </button>
            );
          })}
          <span className="tabs__ind" style={{ transform: `translateX(${ind.x}px)`, width: ind.w }} />
        </nav>
      )}

      {activeBook && !empty && (
        <div className="caption" aria-live="polite">
          <div className="caption__line caption__line--title">
            <span key={activeBook.id} className={`swap swap--${dir > 0 ? 'next' : 'prev'}`}>
              {activeBook.title}
            </span>
          </div>
          <div className="caption__line caption__line--author">
            <span
              key={activeBook.id}
              className={`swap swap--${dir > 0 ? 'next' : 'prev'}`}
              style={{ animationDelay: '50ms' }}
            >
              {activeBook.author || 'Unknown author'}
            </span>
          </div>
          <div className="caption__line caption__line--meta">
            <span
              key={activeBook.id}
              className={`swap swap--${dir > 0 ? 'next' : 'prev'}`}
              style={{ animationDelay: '100ms' }}
            >
              {progressLine(activeBook)}
            </span>
          </div>
        </div>
      )}

      <div ref={stage} className="stage" aria-label="Your books" role="listbox" />

      {empty && (
        <div className="empty glass">
          <p className="empty__title">An empty slab, waiting for stories</p>
          <p className="empty__sub">Add a PDF and it will settle here as a book.</p>
          <AddBookButton />
        </div>
      )}

      <footer className="foot">
        <span>Drop a PDF anywhere to shelve it</span>
        <span className="foot__keys">← → to browse · Enter to open</span>
      </footer>

      {sheetBook && (
        <BookCard
          key={sheetBook.id}
          book={sheetBook}
          enter={sheetEnter}
          canStep={shelf.length > 1}
          onStep={stepSheet}
          cover={coverUrls[sheetBook.id] ?? art[sheetBook.id]?.fallback}
          from={() => carousel.current?.coverRect() ?? null}
          lift={(on) => carousel.current?.liftCover(on)}
          onClose={() => setSheetFor(null)}
        />
      )}

      <Cursor state={sheetFor || reading ? '' : cursor} />
    </div>
  );
}
