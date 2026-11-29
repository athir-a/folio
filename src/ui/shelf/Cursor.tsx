import { useEffect, useRef } from "react";
import type { CursorState } from "./carousel";

/** A soft ring that trails the pointer over the books, labelled OPEN over the front book. */
export function Cursor({ state }: { state: CursorState }) {
  const ring = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!matchMedia("(pointer: fine)").matches) return;
    let x = innerWidth / 2;
    let y = innerHeight / 2;
    let cx = x;
    let cy = y;
    let raf = 0;
    const move = (e: PointerEvent) => {
      x = e.clientX;
      y = e.clientY;
    };
    const tick = () => {
      cx += (x - cx) * 0.22;
      cy += (y - cy) * 0.22;
      if (ring.current)
        ring.current.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;
      raf = requestAnimationFrame(tick);
    };
    addEventListener("pointermove", move);
    tick();
    return () => {
      removeEventListener("pointermove", move);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div
      ref={ring}
      className={`ring ${state ? `ring--${state}` : ""}`}
      aria-hidden="true"
    >
      <span className="ring__dot" />
      <span className="ring__label">Open</span>
    </div>
  );
}
