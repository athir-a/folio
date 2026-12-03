/**
 * The shelf of books standing on the stone slab. Each book is a worn box standing
 * spine out; the active one is pulled out and physically turned in 3D so its cover
 * (the box's right-hand side) faces you, leaning -4.5deg, lifted and pushed forward.
 *
 * Motion follows one spring: `s` (scroll position, in tapes) chases the target `T`.
 * With enough books the shelf is endless (three copies, wrapping far off-screen).
 * Framework-free; React feeds it books and listens to its callbacks.
 */

export interface CarouselItem {
  id: string;
  spine: string | null;
  cover: string | null;
  /** Not yet on the slab (waiting for its drop-in). */
  hidden: boolean;
}

export type CursorState = '' | 'spine' | 'open';

interface Callbacks {
  onActive: (index: number, dir: number) => void;
  onOpen: (index: number) => void;
  onCursor: (state: CursorState) => void;
  /** Whether the shelf wraps round endlessly (only when there are more books than fit). */
  onLoop: (loop: boolean) => void;
}

interface Tape {
  key: string;
  /** Index into the books list. */
  book: number;
  /** Virtual index along the (possibly looped) shelf. */
  v: number;
  el: HTMLDivElement;
  spine: HTMLDivElement;
  cover: HTMLDivElement;
  shadow: HTMLDivElement;
  lift: number;
  /** 0..1 progress of the drop-in, or null when resting. */
  drop: number | null;
  /** Pixels still to slide when books are inserted or removed; eases to 0. */
  offset: number;
  /** 0..1, eases in for copies that appear when the shelf starts looping. */
  appear: number;
}

const COPIES = 3;

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (x: number) => x * x * (3 - 2 * x);
const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Smooth step that lets the open cover push its neighbours apart. */
function B(r: number) {
  if (Math.abs(r) < 1) return (r + Math.sin(Math.PI * r) / Math.PI) / 2;
  return Math.sign(r) * 0.5;
}

/** A short fall with two little bounces. */
function bounce(t: number) {
  const n = 7.5625;
  const d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
}

export class Carousel {
  private items: CarouselItem[] = [];
  private tapes: Tape[] = [];
  private loop = false;
  private s = 0;
  private T = 0;
  private active = -1;
  private hoverV = -1;
  private H = 260;
  private ws = 44;
  private d = 137;
  private gap = 8;
  private W = 800;
  private raf = 0;
  private last = 0;
  private paused = false;
  private sheetOpen = false;
  private lifted: HTMLElement | null = null;
  private mx = -1;
  private my = -1;
  private tiltX = 0;
  private tiltY = 0;
  private onCover = false;
  private dragging = false;
  private drag: { x: number; T0: number; moved: boolean } | null = null;
  private suppressClick = false;
  private wheelTimer = 0;
  private drops = new Map<string, () => void>();
  private lastCursor: CursorState = '';
  private ro: ResizeObserver;
  private tape: HTMLDivElement;
  private shade: HTMLDivElement;

  constructor(
    private root: HTMLElement,
    private cb: Callbacks,
  ) {
    this.shade = document.createElement('div');
    this.shade.className = 'tape-shadows';
    this.tape = document.createElement('div');
    this.tape.className = 'tape';
    root.append(this.shade, this.tape);

    this.ro = new ResizeObserver(() => this.measure());
    this.ro.observe(root);
    this.measure();

    root.addEventListener('wheel', this.onWheel, { passive: false });
    root.addEventListener('pointerdown', this.onDown);
    root.addEventListener('pointermove', this.onHover);
    root.addEventListener('pointerleave', this.onLeave);
    root.addEventListener('click', this.onClick);
    window.addEventListener('pointermove', this.onMove);
    this.raf = requestAnimationFrame(this.loopFrame);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.root.removeEventListener('wheel', this.onWheel);
    this.root.removeEventListener('pointerdown', this.onDown);
    this.root.removeEventListener('pointermove', this.onHover);
    this.root.removeEventListener('pointerleave', this.onLeave);
    this.root.removeEventListener('click', this.onClick);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointermove', this.onDragMove);
    window.removeEventListener('pointerup', this.onUp);
    this.tape.remove();
    this.shade.remove();
    this.drops.forEach((done) => done());
  }

  setBooks(items: CarouselItem[]) {
    const prev = this.items;
    const prevN = prev.length;
    // where every tape is drawn right now, so inserts can slide from there instead of jumping
    const was = new Map(this.tapes.map((t) => [t.key, this.xAt(this.rel(t.v, this.s)) + t.offset]));
    // the book in front now, and the one the shelf is gliding to
    const frontId = prevN ? prev[mod(Math.round(this.s), prevN)]?.id : undefined;
    const targetId = prevN ? prev[mod(Math.round(this.T), prevN)]?.id : undefined;
    this.items = items;
    const N = items.length;
    const loop = this.wantsLoop(N);
    const copies = loop ? COPIES : 1;

    // one tape per book per copy; reuse elements by key so images and lifts persist
    const old = new Map(this.tapes.map((t) => [t.key, t]));
    const next: Tape[] = [];
    for (let c = 0; c < copies; c++) {
      items.forEach((item, i) => {
        // the copy that sits in front keeps key #0, so a short shelf turning into a loop
        // reuses the books already on screen
        const key = `${item.id}#${loop ? (c + COPIES - 1) % COPIES : 0}`;
        const t = old.get(key) ?? this.make(key);
        old.delete(key);
        t.book = i;
        t.v = c * N + i;
        t.el.dataset.v = String(t.v);
        next.push(t);
      });
    }
    old.forEach((t) => {
      t.el.remove();
      t.shadow.remove();
    });
    this.tapes = next;
    for (const t of this.tapes) {
      this.setFace(t.spine, items[t.book].spine);
      this.setFace(t.cover, items[t.book].cover);
    }

    // when the shelf's shape changes, re-seat it on the same books (in the middle copy when
    // looping), keeping any glide in progress so a drop-in still lands where it's headed
    if (loop !== this.loop || N !== prevN) {
      const base = loop ? N : 0;
      const at = (id?: string) => {
        const i = id ? items.findIndex((it) => it.id === id) : -1;
        return i >= 0 ? i : clamp(Math.round(this.T), 0, Math.max(0, N - 1));
      };
      const frac = this.s - Math.round(this.s);
      if (loop !== this.loop) this.cb.onLoop(loop);
      this.loop = loop;
      this.T = base + at(targetId);
      this.s = base + at(frontId) + frac;
      // a short shelf can't glide the long way round; pick the copy nearest the front
      if (loop) this.T = at(targetId) + N * Math.round((this.s - at(targetId)) / N);
    }
    // books already on screen slide from where they were; new ones ease in
    const far = this.W * 0.6;
    for (const t of this.tapes) {
      const from = was.get(t.key);
      if (from === undefined) {
        t.offset = 0;
        t.appear = prevN === 0 || reduced() ? 1 : 0;
        continue;
      }
      const off = from - this.xAt(this.rel(t.v, this.s));
      if (Math.abs(off) > far) {
        // a copy that wrapped round the loop: fade it in rather than sweep it across
        t.offset = 0;
        t.appear = 0;
      } else t.offset = reduced() ? 0 : off;
    }

    // indexes may have shifted, so always re-announce the front book
    this.active = -1;
  }

  /** Glides to a book by the shortest way round. */
  goTo(i: number, instant = false) {
    const N = this.items.length;
    if (!N) return;
    if (this.loop) this.T = i + N * Math.round((this.T - i) / N);
    else this.T = clamp(i, 0, N - 1);
    if (instant || reduced()) this.s = this.T;
  }

  step(dir: number) {
    const N = this.items.length;
    this.T = Math.round(this.T) + dir;
    if (!this.loop) this.T = clamp(this.T, 0, Math.max(0, N - 1));
  }

  /** Whether the details sheet is open (it stops the cover tilting and the cursor states). */
  setSheetOpen(open: boolean) {
    this.sheetOpen = open;
    if (open) this.T = Math.round(this.T);
  }

  /** Drops a hidden book onto the slab; resolves once it has landed. */
  drop(id: string): Promise<void> {
    const book = this.items.findIndex((it) => it.id === id);
    const t = this.tapes
      .filter((x) => x.book === book)
      .sort((a, b) => Math.abs(this.rel(a.v, this.T)) - Math.abs(this.rel(b.v, this.T)))[0];
    if (!t) return Promise.resolve();
    // it's on its way down now, so it stays visible until the next update arrives
    this.items = this.items.map((it, i) => (i === book ? { ...it, hidden: false } : it));
    t.appear = 1;
    t.offset = 0;
    if (reduced()) return Promise.resolve();
    t.drop = 0;
    return new Promise((res) => this.drops.set(id, res));
  }

  /** The screen rectangle of the open book's cover. */
  coverRect(): DOMRect | null {
    const t = this.front();
    return t ? t.cover.getBoundingClientRect() : null;
  }

  /** Hides the open book's cover on the shelf while it's lifted off as the open book. */
  liftCover(lifted: boolean) {
    if (this.lifted) this.lifted.style.visibility = '';
    // the book the shelf is heading to: when switching books it hasn't got there yet
    this.lifted = lifted ? (this.front(this.T)?.cover ?? null) : null;
    if (this.lifted) this.lifted.style.visibility = 'hidden';
  }

  setPaused(p: boolean) {
    if (p === this.paused) return;
    this.paused = p;
    if (!p) {
      this.last = 0;
      this.raf = requestAnimationFrame(this.loopFrame);
    }
  }

  // ---------- internals ----------

  private make(key: string): Tape {
    const el = document.createElement('div');
    el.className = 'bk';
    const spine = document.createElement('div');
    spine.className = 'bk__face bk__spine';
    const cover = document.createElement('div');
    cover.className = 'bk__face bk__cover';
    el.append(spine, cover);
    this.tape.append(el);
    const shadow = document.createElement('div');
    shadow.className = 'bk-shadow';
    this.shade.append(shadow);
    return { key, book: 0, v: 0, el, spine, cover, shadow, lift: 0, drop: null, offset: 0, appear: 1 };
  }

  private setFace(face: HTMLDivElement, url: string | null) {
    const v = url ? `url("${url}")` : '';
    if (face.style.backgroundImage !== v) face.style.backgroundImage = v;
  }

  /**
   * The shelf only wraps round when its books more than fill the slab; otherwise the
   * same book would show up on both sides at once.
   */
  private wantsLoop(N: number) {
    return N * (this.ws + this.gap) > this.W + this.d + 2 * (this.ws + this.gap);
  }

  private measure() {
    this.H = this.root.clientHeight || 260;
    this.W = this.root.clientWidth || 800;
    this.ws = (this.H * 142) / 840;
    // the cover face is the PDF's real cover, so the box is as deep as a book page is wide
    this.d = this.H / 1.414;
    this.gap = this.H * 0.03;
    this.root.style.setProperty('--ws', `${this.ws}px`);
    this.root.style.setProperty('--d', `${this.d}px`);
    // a resize can change whether the books fill the slab
    if (this.items.length && this.wantsLoop(this.items.length) !== this.loop) this.setBooks(this.items);
  }

  /** Relative index of a virtual tape to a scroll position, wrapped into the loop. */
  private rel(v: number, at: number) {
    if (!this.loop) return v - at;
    const L = this.tapes.length;
    return mod(v - at + L / 2, L) - L / 2;
  }

  /** Centre of a tape at relative index r: spines step along, the open cover pushes its neighbours apart. */
  private xAt(r: number) {
    return r * (this.ws + this.gap) + (this.d - this.ws + 1.6 * this.gap) * B(r);
  }

  private front(at = this.s): Tape | undefined {
    let best: Tape | undefined;
    let bestR = Infinity;
    for (const t of this.tapes) {
      const r = Math.abs(this.rel(t.v, at));
      if (r < bestR) {
        bestR = r;
        best = t;
      }
    }
    return best;
  }

  private loopFrame = (now: number) => {
    if (this.paused) return;
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60;
    this.last = now;
    this.frame(dt);
    this.raf = requestAnimationFrame(this.loopFrame);
  };

  private frame(dt: number) {
    const N = this.items.length;
    const instant = reduced();

    // the spring
    const k = this.dragging ? 18 : 5.2;
    this.s += (this.T - this.s) * (instant ? 1 : 1 - Math.exp(-k * dt));
    if (Math.abs(this.T - this.s) < 1e-4) this.s = this.T;
    if (this.loop && Math.abs(this.s) > 4 * N) {
      const shift = Math.round(this.s / N) * N - N;
      this.s -= shift;
      this.T -= shift;
    }

    if (N) {
      const idx = mod(Math.round(this.s), N);
      if (idx !== this.active) {
        this.active = idx;
        this.cb.onActive(idx, Math.sign(this.T - this.s) || 1);
      }
    }

    // is the pointer over the open cover?
    const rect = this.root.getBoundingClientRect();
    const cx0 = rect.left + rect.width / 2;
    const cy0 = rect.top + rect.height / 2;
    this.onCover =
      !this.sheetOpen &&
      N > 0 &&
      Math.abs(this.mx - cx0) < 0.55 * this.d &&
      Math.abs(this.my - cy0) < 0.55 * this.H &&
      Math.abs(this.T - this.s) < 0.3;
    const ty = this.onCover
      ? ((this.mx - cx0) / (0.55 * this.d)) * 9
      : this.mx < 0
        ? 0
        : ((this.mx - innerWidth / 2) / innerWidth) * 5;
    const tx = this.onCover ? (-(this.my - cy0) / (this.H / 2)) * 6 : 0;
    const kt = instant ? 1 : 1 - Math.exp(-7 * dt);
    this.tiltY += (ty - this.tiltY) * kt;
    this.tiltX += (tx - this.tiltX) * kt;

    const { H, ws, d } = this;
    const edge = this.W / 2;
    const kl = instant ? 1 : 1 - Math.exp(-12 * dt);

    for (const t of this.tapes) {
      const item = this.items[t.book];
      const r = this.rel(t.v, this.s);
      const a = Math.abs(r);
      // ease out any slide left over from an insert, and any fade-in of a new copy
      t.offset = instant || Math.abs(t.offset) < 0.1 ? 0 : t.offset * Math.exp(-9 * dt);
      t.appear = instant ? 1 : Math.min(1, t.appear + dt / 0.35);
      const x = this.xAt(r) + t.offset;

      // fade out as books reach the ends of the slab, where the grass hides them
      const fade = clamp((edge - Math.abs(x) - ws * 0.2) / (ws * 1.6), 0, 1);

      // advance a drop-in first, so it always finishes even if the book is off-screen
      let dropY = 0;
      let shadowK = 1;
      if (t.drop !== null) {
        t.drop = Math.min(1, t.drop + dt / 0.9);
        const b = bounce(t.drop);
        dropY = -(1 - b) * H * 1.5;
        shadowK = 0.3 + 0.7 * b;
        if (t.drop >= 1) {
          t.drop = null;
          this.drops.get(item.id)?.();
          this.drops.delete(item.id);
        }
      }

      const hidden = item.hidden && t.drop === null;
      if (hidden || fade <= 0.001 || Math.abs(x) > edge + 1.5 * d) {
        if (t.el.style.visibility !== 'hidden') {
          t.el.style.visibility = 'hidden';
          t.shadow.style.visibility = 'hidden';
        }
        continue;
      }
      t.el.style.visibility = '';
      t.shadow.style.visibility = '';

      const o = smooth(Math.max(0, 1 - a));
      const wantLift = t.v === this.hoverV && a > 0.5 ? 1 : 0;
      t.lift += (wantLift - t.lift) * kl;

      const ry = -90 * o + this.tiltY * o;
      const rx = this.tiltX * o;
      const rz = -4.5 * o;
      const z = o * 0.2 * H;
      const y = -o * 0.025 * H - t.lift * 0.045 * H + dropY;
      t.el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, ${z.toFixed(2)}px) rotateZ(${rz.toFixed(3)}deg) rotateX(${rx.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg)`;
      t.el.style.zIndex = String(Math.round(100 - a * 4));
      const alpha = fade * t.appear;
      t.el.style.opacity = alpha < 1 ? alpha.toFixed(3) : '';
      t.el.style.setProperty('--shade-sp', (o * 0.55).toFixed(3));
      t.el.style.setProperty('--shade-cv', ((1 - o) * 0.5).toFixed(3));

      // contact shadow on the stone: wide under the turned cover, narrow under a spine,
      // thrown to the left by the low sun on the right
      const foot = ws + (d - ws) * o;
      const cast = H * 0.28;
      const airborne = 1 - Math.min(1, -(dropY - t.lift * 0.045 * H) / (H * 1.2));
      t.shadow.style.width = `${(foot + cast).toFixed(1)}px`;
      t.shadow.style.opacity = (alpha * shadowK * airborne).toFixed(3);
      t.shadow.style.transform = `translate3d(${(x - foot / 2 - cast).toFixed(1)}px, ${(o * H * 0.035).toFixed(1)}px, 0) scale(${(0.6 + 0.4 * shadowK * airborne).toFixed(3)})`;
    }

    const hovered = this.hoverV >= 0 ? this.tapes.find((t) => t.v === this.hoverV) : undefined;
    const cursor: CursorState = this.sheetOpen
      ? ''
      : this.onCover || (hovered && Math.abs(this.rel(hovered.v, this.s)) < 0.5)
        ? 'open'
        : hovered
          ? 'spine'
          : '';
    if (cursor !== this.lastCursor) {
      this.lastCursor = cursor;
      this.cb.onCursor(cursor);
    }
  }

  private tapeFrom(target: EventTarget | null): Tape | undefined {
    const el = (target as HTMLElement | null)?.closest?.('.bk') as HTMLElement | null;
    if (!el) return undefined;
    const v = Number(el.dataset.v);
    return this.tapes.find((t) => t.v === v);
  }

  private onMove = (e: PointerEvent) => {
    this.mx = e.clientX;
    this.my = e.clientY;
  };

  private onHover = (e: PointerEvent) => {
    if (this.drag?.moved) return;
    this.hoverV = this.tapeFrom(e.target)?.v ?? -1;
  };

  private onLeave = () => {
    this.hoverV = -1;
  };

  private onWheel = (e: WheelEvent) => {
    if (this.items.length < 2 || this.sheetOpen) return;
    e.preventDefault();
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    const max = this.items.length - 1;
    this.T += (delta / (this.ws + this.gap)) * 0.5;
    if (!this.loop) this.T = clamp(this.T, -0.3, max + 0.3);
    clearTimeout(this.wheelTimer);
    this.wheelTimer = window.setTimeout(() => {
      this.T = Math.round(this.T);
      if (!this.loop) this.T = clamp(this.T, 0, max);
    }, 160);
  };

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 || this.sheetOpen) return;
    this.drag = { x: e.clientX, T0: this.T, moved: false };
    this.suppressClick = false;
    window.addEventListener('pointermove', this.onDragMove);
    window.addEventListener('pointerup', this.onUp, { once: true });
  };

  private onDragMove = (e: PointerEvent) => {
    const d = this.drag;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) > 5) {
      d.moved = true;
      this.dragging = true;
      this.hoverV = -1;
    }
    if (!d.moved) return;
    let t = d.T0 - dx / (this.ws + this.gap);
    if (!this.loop) {
      // rubber band past either end
      const max = Math.max(0, this.items.length - 1);
      if (t < 0) t *= 0.3;
      if (t > max) t = max + (t - max) * 0.3;
    }
    this.T = t;
  };

  private onUp = () => {
    window.removeEventListener('pointermove', this.onDragMove);
    const d = this.drag;
    this.drag = null;
    this.dragging = false;
    if (!d?.moved) return;
    this.suppressClick = true;
    this.T = Math.round(this.T);
    if (!this.loop) this.T = clamp(this.T, 0, Math.max(0, this.items.length - 1));
  };

  private onClick = (e: MouseEvent) => {
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    if (this.sheetOpen) return;
    const t = this.tapeFrom(e.target);
    if (!t) return;
    const r = this.rel(t.v, this.s);
    if (Math.abs(r) < 0.5) this.cb.onOpen(t.book);
    else {
      this.T = Math.round(this.T + r);
      if (!this.loop) this.T = clamp(this.T, 0, Math.max(0, this.items.length - 1));
    }
  };
}
