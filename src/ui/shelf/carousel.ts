/**
 * Book carousel standing on the stone slab: a row of 3D book boxes where the
 * centre book turns to show its cover and the rest show their spines.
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
}

interface Node {
  item: CarouselItem;
  el: HTMLDivElement;
  shadow: HTMLDivElement;
  cover: HTMLImageElement;
  spine: HTMLImageElement;
  lift: number;
  /** 0..1 progress of the drop-in, or null when resting. */
  drop: number | null;
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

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
  private nodes: Node[] = [];
  private s = 0;
  private T = 0;
  private active = -1;
  private hover = -1;
  private H = 260;
  private W = 800;
  private raf = 0;
  private paused = false;
  private tilt = { x: 0, y: 0, tx: 0, ty: 0 };
  private drag: {
    x: number;
    T0: number;
    moved: boolean;
    vx: number;
    lx: number;
    lt: number;
  } | null = null;
  private wheelTimer = 0;
  private drops = new Map<string, () => void>();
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
    window.addEventListener('pointermove', this.onTilt);
    this.loop();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.root.removeEventListener('wheel', this.onWheel);
    this.root.removeEventListener('pointerdown', this.onDown);
    this.root.removeEventListener('pointermove', this.onHover);
    this.root.removeEventListener('pointerleave', this.onLeave);
    window.removeEventListener('pointermove', this.onTilt);
    window.removeEventListener('pointermove', this.onDragMove);
    window.removeEventListener('pointerup', this.onUp);
    this.tape.remove();
    this.shade.remove();
    this.drops.forEach((done) => done());
  }

  setBooks(items: CarouselItem[]) {
    const old = new Map(this.nodes.map((n) => [n.item.id, n]));
    const prevId = this.nodes[this.active]?.item.id;
    this.nodes = items.map((item) => {
      const n = old.get(item.id) ?? this.make(item);
      old.delete(item.id);
      n.item = item;
      if (item.cover && n.cover.getAttribute('src') !== item.cover) n.cover.src = item.cover;
      if (item.spine && n.spine.getAttribute('src') !== item.spine) n.spine.src = item.spine;
      return n;
    });
    old.forEach((n) => {
      n.el.remove();
      n.shadow.remove();
      this.drops.get(n.item.id)?.();
    });
    this.nodes.forEach((n, i) => (n.el.dataset.i = String(i)));

    // keep the same book in front after inserts/removals
    const keep = prevId ? this.nodes.findIndex((n) => n.item.id === prevId) : -1;
    const max = Math.max(0, this.nodes.length - 1);
    if (keep >= 0) {
      const shift = keep - this.active;
      this.s += shift;
      this.T += shift;
    }
    this.T = clamp(Math.round(this.T), 0, max);
    this.s = clamp(this.s, -1, max + 1);
    this.active = -1;
  }

  goTo(i: number, instant = false) {
    this.T = clamp(i, 0, Math.max(0, this.nodes.length - 1));
    if (instant || reduced()) this.s = this.T;
  }

  step(dir: number) {
    this.goTo(Math.round(this.T) + dir);
  }

  /** Drops a hidden book onto the slab; resolves once it has landed. */
  drop(id: string): Promise<void> {
    const n = this.nodes.find((x) => x.item.id === id);
    if (!n) return Promise.resolve();
    if (reduced()) {
      n.drop = null;
      n.item = { ...n.item, hidden: false };
      return Promise.resolve();
    }
    n.drop = 0;
    n.item = { ...n.item, hidden: false };
    return new Promise((res) => this.drops.set(id, res));
  }

  coverRect(): DOMRect | null {
    const n = this.nodes[this.active];
    return n ? n.cover.getBoundingClientRect() : null;
  }

  setPaused(p: boolean) {
    if (p === this.paused) return;
    this.paused = p;
    if (!p) this.loop();
  }

  // ---------- internals ----------

  private make(item: CarouselItem): Node {
    const el = document.createElement('div');
    el.className = 'bk';
    const face = (cls: string) => {
      const f = document.createElement('div');
      f.className = `bk__face ${cls}`;
      el.append(f);
      return f;
    };
    const cover = document.createElement('img');
    cover.alt = '';
    cover.draggable = false;
    face('bk__cover').append(cover);
    const spine = document.createElement('img');
    spine.alt = '';
    spine.draggable = false;
    face('bk__spine').append(spine);
    face('bk__edge');
    face('bk__back');
    face('bk__top');
    this.tape.append(el);

    const shadow = document.createElement('div');
    shadow.className = 'bk-shadow';
    this.shade.append(shadow);
    return { item, el, shadow, cover, spine, lift: 0, drop: null };
  }

  private measure() {
    this.H = this.root.clientHeight || 260;
    this.W = this.root.clientWidth || 800;
    const CW = this.H / 1.414;
    const D = this.H * 0.17;
    this.root.style.setProperty('--bk-w', `${CW}px`);
    this.root.style.setProperty('--bk-d', `${D}px`);
  }

  /** Horizontal position of a book at offset d from the centre. */
  private xAt(d: number) {
    const CW = this.H / 1.414;
    const D = this.H * 0.17;
    const a = Math.abs(d);
    const near = Math.min(a, 1) * (CW / 2 + D / 2 + D * 0.12);
    const far = Math.max(a - 1, 0) * D * 1.06;
    return Math.sign(d) * (near + far);
  }

  private loop = () => {
    if (this.paused) return;
    this.frame();
    this.raf = requestAnimationFrame(this.loop);
  };

  private frame() {
    const k = reduced() ? 1 : 0.14;
    if (!this.drag) this.s += (this.T - this.s) * k;
    if (Math.abs(this.T - this.s) < 0.0005 && !this.drag) this.s = this.T;

    const t = this.tilt;
    t.x += (t.tx - t.x) * 0.06;
    t.y += (t.ty - t.y) * 0.06;
    this.tape.style.transform = `rotateX(${(-t.y * 1.2).toFixed(3)}deg) rotateY(${(t.x * 2).toFixed(3)}deg)`;

    const idx = clamp(Math.round(this.s), 0, this.nodes.length - 1);
    if (idx !== this.active && this.nodes.length) {
      const dir = Math.sign(idx - this.active) || 1;
      this.active = idx;
      this.cb.onActive(idx, dir);
    }

    const CW = this.H / 1.414;
    const D = this.H * 0.17;
    const edge = this.W / 2;

    this.nodes.forEach((n, i) => {
      const d = i - this.s;
      const a = Math.abs(d);
      const x = this.xAt(d);
      const turn = Math.min(a, 1);
      const angle = turn * 90;

      // fade out as books reach the ends of the slab, where the grass hides them
      const fade = clamp((edge - Math.abs(x) - D * 0.2) / (D * 1.6), 0, 1);
      const visible = !n.item.hidden && fade > 0.001;

      const wantLift = i === this.hover && a > 0.5 ? 1 : 0;
      n.lift += (wantLift - n.lift) * 0.2;

      let y = -n.lift * 8;
      let shadowK = 1;
      if (n.drop !== null) {
        n.drop = Math.min(1, n.drop + 1 / 54);
        const b = bounce(n.drop);
        y -= (1 - b) * this.H * 1.5;
        shadowK = 0.3 + 0.7 * b;
        if (n.drop >= 1) {
          n.drop = null;
          this.drops.get(n.item.id)?.();
          this.drops.delete(n.item.id);
        }
      }

      if (!visible) {
        n.el.style.visibility = 'hidden';
        n.shadow.style.visibility = 'hidden';
        return;
      }
      n.el.style.visibility = '';
      n.shadow.style.visibility = '';
      n.el.style.opacity = String(fade);
      n.el.style.zIndex = String(1000 - Math.round(a * 10));
      // turning pivots on the book's centre, which would swing the spine toward the camera;
      // push it back so every book stands on the same line of the slab
      const z = -a * 4 - turn * ((CW - D) / 2);
      n.el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, ${z.toFixed(2)}px) rotateY(${angle.toFixed(2)}deg)`;
      // shade spines a little as they recede, and the cover as it turns away
      n.el.style.setProperty('--shade', (Math.min(a, 4) * 0.06 + (turn > 0 && turn < 1 ? turn * 0.15 : 0)).toFixed(3));

      // contact shadow: wide under the cover, narrow under a spine, falling to the lower left
      const foot = CW + (D - CW) * turn;
      const lifted = 1 - Math.min(1, -y / (this.H * 1.2));
      // the low sun on the right throws each shadow out to the left of the book's foot
      const cast = this.H * 0.28;
      n.shadow.style.width = `${(foot + cast).toFixed(1)}px`;
      n.shadow.style.opacity = (fade * shadowK * lifted).toFixed(3);
      n.shadow.style.transform = `translate3d(${(x - foot / 2 - cast).toFixed(1)}px, 0, 0) scale(${(0.6 + 0.4 * shadowK * lifted).toFixed(3)})`;
    });

    const cursor: CursorState = this.hover < 0 ? '' : this.hover === this.active ? 'open' : 'spine';
    if (cursor !== this.lastCursor) {
      this.lastCursor = cursor;
      this.cb.onCursor(cursor);
    }
  }

  private lastCursor: CursorState = '';

  private indexFrom(target: EventTarget | null): number {
    const el = (target as HTMLElement | null)?.closest?.('.bk') as HTMLElement | null;
    return el ? Number(el.dataset.i) : -1;
  }

  private onHover = (e: PointerEvent) => {
    if (this.drag?.moved) return;
    this.hover = this.indexFrom(e.target);
  };

  private onLeave = () => {
    this.hover = -1;
  };

  private onTilt = (e: PointerEvent) => {
    this.tilt.tx = (e.clientX / innerWidth) * 2 - 1;
    this.tilt.ty = (e.clientY / innerHeight) * 2 - 1;
  };

  private onWheel = (e: WheelEvent) => {
    if (this.nodes.length < 2) return;
    e.preventDefault();
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    const max = this.nodes.length - 1;
    this.T = clamp(this.T + delta / 120, -0.3, max + 0.3);
    clearTimeout(this.wheelTimer);
    this.wheelTimer = window.setTimeout(() => (this.T = clamp(Math.round(this.T), 0, max)), 140);
  };

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    this.drag = {
      x: e.clientX,
      T0: this.s,
      moved: false,
      vx: 0,
      lx: e.clientX,
      lt: performance.now(),
    };
    window.addEventListener('pointermove', this.onDragMove);
    window.addEventListener('pointerup', this.onUp, { once: true });
  };

  private onDragMove = (e: PointerEvent) => {
    const d = this.drag;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 5) d.moved = true;
    const now = performance.now();
    d.vx = (e.clientX - d.lx) / Math.max(1, now - d.lt);
    d.lx = e.clientX;
    d.lt = now;
    const max = Math.max(0, this.nodes.length - 1);
    let t = d.T0 - dx / (this.H * 0.17 * 1.06);
    // rubber band past either end
    if (t < 0) t *= 0.3;
    if (t > max) t = max + (t - max) * 0.3;
    this.s = t;
    this.T = t;
  };

  private onUp = (e: PointerEvent) => {
    window.removeEventListener('pointermove', this.onDragMove);
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    const max = Math.max(0, this.nodes.length - 1);
    if (d.moved) {
      const fling = -d.vx * 6;
      this.T = clamp(Math.round(this.s + fling), 0, max);
      return;
    }
    const i = this.indexFrom(e.target);
    if (i < 0) return;
    if (i === this.active && Math.abs(this.s - i) < 0.3) this.cb.onOpen(i);
    else this.goTo(i);
  };
}
