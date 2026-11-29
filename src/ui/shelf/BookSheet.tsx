import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BookRecord } from "../../db/libraryDb";
import { useLibrary } from "../../state/libraryStore";

interface Props {
  book: BookRecord;
  cover?: string;
  /** Where the book's cover sits on screen, so the sheet can grow out of it. */
  from: () => DOMRect | null;
  onClose: () => void;
}

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const EASE = "cubic-bezier(.22,.9,.24,1)";

function dateLabel(ms: number) {
  return new Date(ms).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Details for one book: grows out of its cover, with an ink-blot reveal of the art. */
export function BookSheet({ book, cover, from, onClose }: Props) {
  const card = useRef<HTMLDivElement>(null);
  const openBook = useLibrary((s) => s.openBook);
  const removeBook = useLibrary((s) => s.removeBook);
  const [closing, setClosing] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const pct = Math.round(
    ((book.lastPage - 1) / Math.max(1, book.pageCount - 1)) * 100,
  );
  const started = book.lastPage > 1;

  /** FLIP transform that maps the card onto the cover rectangle. */
  const fromTransform = () => {
    const r = from();
    const el = card.current;
    if (!r || !el) return null;
    const c = el.getBoundingClientRect();
    const sx = r.width / c.width;
    const sy = r.height / c.height;
    return `translate(${r.left - c.left}px, ${r.top - c.top}px) scale(${sx}, ${sy})`;
  };

  useLayoutEffect(() => {
    const el = card.current;
    if (!el || reduced()) return;
    const t = fromTransform();
    if (!t) return;
    el.animate(
      [
        { transform: t, opacity: 0.4, borderRadius: "4px" },
        { transform: "none", opacity: 1, borderRadius: "22px" },
      ],
      { duration: 560, easing: EASE },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = (after?: () => void) => {
    if (closing) return;
    const el = card.current;
    const t = fromTransform();
    if (!el || !t || reduced()) {
      onClose();
      after?.();
      return;
    }
    setClosing(true);
    const anim = el.animate(
      [
        { transform: "none", opacity: 1 },
        { transform: t, opacity: 0 },
      ],
      { duration: 380, easing: "cubic-bezier(.5,0,.75,0)", fill: "forwards" },
    );
    anim.onfinish = () => {
      onClose();
      after?.();
    };
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const read = () => {
    onClose();
    openBook(book.id);
  };

  return (
    <div
      className={`sheet ${closing ? "sheet--closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={book.title}
    >
      <div className="sheet__backdrop" onClick={() => close()} />
      <div ref={card} className="sheet__card glass">
        <div className="sheet__art">
          {cover ? (
            <img className="sheet__cover ink" src={cover} alt="" />
          ) : (
            <div className="sheet__cover ink" />
          )}
        </div>
        <div className="sheet__info">
          <p className="dl lbl" style={{ ["--i" as string]: 0 }}>
            {book.author || "Unknown author"}
          </p>
          <h2 className="dl sheet__title" style={{ ["--i" as string]: 1 }}>
            {book.title}
          </h2>
          <p className="dl sheet__meta" style={{ ["--i" as string]: 2 }}>
            {book.pageCount} pages · added {dateLabel(book.addedAt)} · {pct}%
            read
          </p>
          <div className="dl sheet__bar" style={{ ["--i" as string]: 3 }}>
            <div style={{ width: `${pct}%` }} />
          </div>
          <div className="dl sheet__actions" style={{ ["--i" as string]: 4 }}>
            <button className="btn btn--primary" onClick={read} autoFocus>
              {started ? `Continue from page ${book.lastPage}` : "Read"}
            </button>
            {confirm ? (
              <button
                className="btn btn--danger"
                onClick={() => close(() => void removeBook(book.id))}
              >
                Yes, remove it
              </button>
            ) : (
              <button
                className="btn btn--ghost"
                onClick={() => setConfirm(true)}
              >
                Remove from shelf
              </button>
            )}
          </div>
        </div>
        <button
          className="sheet__close"
          onClick={() => close()}
          aria-label="Close"
        >
          ×
        </button>
      </div>
    </div>
  );
}
