import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { BookRecord } from "../../db/libraryDb";
import { useLibrary } from "../../state/libraryStore";
import { SettingsButtons } from "../common/SettingsButtons";
import { AddBookButton } from "./AddBookButton";
import { BookSheet } from "./BookSheet";
import { Carousel, type CursorState } from "./carousel";
import { Cursor } from "./Cursor";
import { fallbackCover, spineImage } from "./spineArt";

const TABS = [
  { label: "All", from: "", to: "" },
  { label: "A–E", from: "A", to: "E" },
  { label: "F–J", from: "F", to: "J" },
  { label: "K–O", from: "K", to: "O" },
  { label: "P–T", from: "P", to: "T" },
  { label: "U–Z", from: "U", to: "Z" },
];

const initial = (b: BookRecord) => {
  const c = b.title.trim().charAt(0).toUpperCase();
  return c >= "A" && c <= "Z" ? c : "";
};

function tabFor(b: BookRecord | undefined) {
  if (!b) return 0;
  const c = initial(b);
  const i = TABS.findIndex((t) => t.from && c >= t.from && c <= t.to);
  return i < 0 ? 0 : i;
}

function progressLine(b: BookRecord) {
  const pages = `${b.pageCount} ${b.pageCount === 1 ? "page" : "pages"}`;
  return b.lastPage > 1
    ? `${pages} · page ${b.lastPage}`
    : `${pages} · not started`;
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
    () =>
      [...rawBooks].sort((a, b) =>
        a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
      ),
    [rawBooks],
  );

  // the carousel's callbacks outlive renders, so they read the latest sorted list from a ref
  const booksRef = useRef(books);
  booksRef.current = books;

  const stage = useRef<HTMLDivElement>(null);
  const carousel = useRef<Carousel | null>(null);
  const [active, setActive] = useState(0);
  const [dir, setDir] = useState(1);
  const [cursor, setCursor] = useState<CursorState>("");
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  const [spines, setSpines] = useState<Record<string, string>>({});
  const [fallbacks, setFallbacks] = useState<Record<string, string>>({});
  const [dropping, setDropping] = useState<string | null>(null);

  // ---------- carousel lifecycle ----------
  useEffect(() => {
    if (!stage.current) return;
    const c = new Carousel(stage.current, {
      onActive: (i, d) => {
        setActive(i);
        setDir(d);
      },
      onOpen: (i) => setSheetFor(booksRef.current[i]?.id ?? null),
      onCursor: setCursor,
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
      if (!spines[b.id])
        void spineImage(b).then(
          (url) => live && setSpines((s) => ({ ...s, [b.id]: url })),
        );
      if (!coverUrls[b.id] && !fallbacks[b.id])
        void fallbackCover(b).then(
          (url) => live && setFallbacks((s) => ({ ...s, [b.id]: url })),
        );
    }
    return () => {
      live = false;
    };
  }, [books, coverUrls, spines, fallbacks]);

  useEffect(() => {
    carousel.current?.setBooks(
      books.map((b) => ({
        id: b.id,
        spine: spines[b.id] ?? null,
        cover: coverUrls[b.id] ?? fallbacks[b.id] ?? null,
        hidden: !!entering[b.id] && dropping !== b.id,
      })),
    );
  }, [books, spines, coverUrls, fallbacks, entering, dropping, loaded]);

  // ---------- new books drop onto the slab, one at a time ----------
  // a ref guards the queue, so re-renders mid-drop never cancel the pending fall
  const inFlight = useRef<string | null>(null);
  useEffect(() => {
    const c = carousel.current;
    if (inFlight.current || !c) return;
    const index = books.findIndex((b) => entering[b.id]);
    if (index < 0) return;
    const id = books[index].id;
    inFlight.current = id;
    c.goTo(index);
    window.setTimeout(() => {
      setDropping(id);
      void c.drop(id).then(() => {
        land(id);
        finishEnter(id);
        inFlight.current = null;
        setDropping(null);
      });
    }, 520);
  }, [books, entering, dropping, land, finishEnter]);

  // ---------- pause the frame loop while reading ----------
  useEffect(() => {
    carousel.current?.setPaused(reading);
  }, [reading]);

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (reading || sheetFor) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, [contenteditable]")) return;
      if (e.key === "ArrowRight") carousel.current?.step(1);
      else if (e.key === "ArrowLeft") carousel.current?.step(-1);
      else if (e.key === "Enter" && books[active] && !t.closest("button"))
        setSheetFor(books[active].id);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reading, sheetFor, books, active]);

  // ---------- tabs ----------
  const activeBook = books[active];
  const tab = tabFor(activeBook);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [ind, setInd] = useState({ x: 0, w: 0 });
  useLayoutEffect(() => {
    const place = () => {
      const el = tabRefs.current[tab];
      if (el) setInd({ x: el.offsetLeft, w: el.offsetWidth });
    };
    place();
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  }, [tab, loaded]);

  const jump = (i: number) => {
    const t = TABS[i];
    const index = t.from
      ? books.findIndex((b) => initial(b) >= t.from && initial(b) <= t.to)
      : 0;
    if (index >= 0) carousel.current?.goTo(index);
  };

  const empty = loaded && books.length === 0;
  const sheetBook = books.find((b) => b.id === sheetFor);

  return (
    <div className={`library ${reading ? "library--hidden" : ""}`}>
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
            const has =
              !t.from ||
              books.some((b) => initial(b) >= t.from && initial(b) <= t.to);
            return (
              <button
                key={t.label}
                ref={(el) => {
                  tabRefs.current[i] = el;
                }}
                className={`tabs__tab ${i === tab ? "is-on" : ""}`}
                disabled={!has}
                onClick={() => jump(i)}
              >
                {t.label}
              </button>
            );
          })}
          <span
            className="tabs__ind"
            style={{ transform: `translateX(${ind.x}px)`, width: ind.w }}
          />
        </nav>
      )}

      {activeBook && !empty && (
        <div className="caption" aria-live="polite">
          <div className="caption__line caption__line--title">
            <span
              key={activeBook.id}
              className={`swap swap--${dir > 0 ? "next" : "prev"}`}
            >
              {activeBook.title}
            </span>
          </div>
          <div className="caption__line caption__line--author">
            <span
              key={activeBook.id}
              className={`swap swap--${dir > 0 ? "next" : "prev"}`}
              style={{ animationDelay: "50ms" }}
            >
              {activeBook.author || "Unknown author"}
            </span>
          </div>
          <div className="caption__line caption__line--meta">
            <span
              key={activeBook.id}
              className={`swap swap--${dir > 0 ? "next" : "prev"}`}
              style={{ animationDelay: "100ms" }}
            >
              {progressLine(activeBook)}
            </span>
          </div>
        </div>
      )}

      <div
        ref={stage}
        className="stage"
        aria-label="Your books"
        role="listbox"
      />

      {books.length > 1 && (
        <>
          <button
            className="arrow arrow--prev glass"
            aria-label="Previous book"
            onClick={() => carousel.current?.step(-1)}
            disabled={active === 0}
          >
            ←
          </button>
          <button
            className="arrow arrow--next glass"
            aria-label="Next book"
            onClick={() => carousel.current?.step(1)}
            disabled={active === books.length - 1}
          >
            →
          </button>
        </>
      )}

      {empty && (
        <div className="empty glass">
          <p className="empty__title">An empty slab, waiting for stories</p>
          <p className="empty__sub">
            Add a PDF and it will settle here as a book.
          </p>
          <AddBookButton />
        </div>
      )}

      <footer className="foot">
        <span>Drop a PDF anywhere to shelve it</span>
        <span className="foot__keys">← → to browse · Enter to open</span>
      </footer>

      {sheetBook && (
        <BookSheet
          book={sheetBook}
          cover={coverUrls[sheetBook.id] ?? fallbacks[sheetBook.id]}
          from={() => carousel.current?.coverRect() ?? null}
          onClose={() => setSheetFor(null)}
        />
      )}

      <Cursor state={sheetFor || reading ? "" : cursor} />
    </div>
  );
}
