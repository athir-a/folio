import type { BookRecord } from '../../db/libraryDb';
import { hexToRgb, hslToHex, luminance, rgbToHsl } from '../../lib/color';
import { hashString, mulberry32 } from '../../lib/random';

/**
 * Box art for each book, drawn on a canvas like a worn printed box, in the colours of
 * the book's own cover:
 * - spine (142:840): a full-colour crop of the cover at the top, the title running down
 *   in a condensed serif, the author's surname, and a boxed badge at the foot;
 * - fallback cover (636:900), only for PDFs whose first page could not be rendered:
 *   a header line, a big condensed serif title, an emblem and a badge.
 * The turned-out face of a book shows its real cover. Swap this module out to use
 * hand-made art.
 */

export const SPINE_W = 142;
export const SPINE_H = 840;
export const COVER_W = 636;
export const COVER_H = 900;
const DPR = 2;

const INK = '#141414';
const CREAM = '#f4ecdc';

const cache = new Map<string, string>();
const images = new Map<string, Promise<HTMLImageElement | null>>();

interface Palette {
  /** Board colour, taken from the cover. */
  base: string;
  /** Text and rules: cream on dark boards, ink on light ones. */
  text: string;
  /** A second tone of the cover colour for bands and accents. */
  accent: string;
}

/** The book's cover colour, kept rich enough to read as a coloured box. */
function paletteFor(book: BookRecord): Palette {
  const [r, g, b] = hexToRgb(book.color);
  const hsl = rgbToHsl(r, g, b);
  const s = hsl.s < 0.08 ? hsl.s : Math.min(0.75, Math.max(0.35, hsl.s));
  const l = Math.min(0.62, Math.max(0.22, hsl.l));
  const base = hslToHex({ h: hsl.h, s, l });
  const dark = luminance(base) < 0.28;
  const text = dark ? CREAM : INK;
  const accent = hslToHex({
    h: hsl.h,
    s: Math.min(0.85, s + 0.1),
    l: dark ? Math.min(0.8, l + 0.25) : Math.max(0.12, l - 0.25),
  });
  return { base, text, accent };
}

function surname(author?: string) {
  if (!author) return '';
  const first = author.split(/[,;&]| and /)[0].trim();
  const parts = first.split(/\s+/);
  return (parts[parts.length - 1] ?? '').toUpperCase();
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * DPR);
  c.height = Math.round(h * DPR);
  const ctx = c.getContext('2d')!;
  ctx.scale(DPR, DPR);
  return { c, ctx };
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  let p = images.get(url);
  if (!p) {
    p = new Promise((res) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => res(null);
      img.src = url;
    });
    images.set(url, p);
  }
  return p;
}

/** Scuffed board: speckle, soft blotches and darkened, worn edges. */
function wear(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number) {
  const rand = mulberry32(seed);
  ctx.save();
  for (let i = 0; i < (w * h) / 90; i++) {
    ctx.globalAlpha = 0.04 + rand() * 0.07;
    ctx.fillStyle = rand() > 0.5 ? '#000' : '#fff';
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 1.5, 1 + rand() * 1.5);
  }
  ctx.globalAlpha = 1;
  for (let i = 0; i < 7; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 10 + rand() * 40;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,250,235,${0.06 + rand() * 0.08})`);
    g.addColorStop(1, 'rgba(255,250,235,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const edge = Math.min(w, h) * 0.08;
  const edges: [number, number, number, number][] = [
    [0, 0, edge, 0],
    [w, 0, w - edge, 0],
    [0, 0, 0, edge],
    [0, h, 0, h - edge],
  ];
  for (const [x0, y0, x1, y1] of edges) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(20,10,4,.32)');
    g.addColorStop(1, 'rgba(20,10,4,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  // rubbed-off corners
  ctx.globalAlpha = 0.3;
  ctx.fillStyle = '#f7f0e0';
  for (const [x, y] of [
    [0, 0],
    [w, 0],
    [0, h],
    [w, h],
  ]) {
    ctx.beginPath();
    ctx.arc(x, y, 3 + rand() * 5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** The cover image cropped to fill a box, like object-fit: cover. */
function coverCrop(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / img.width, h / img.height);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(img, (img.width - sw) / 2, 0, sw, sh, x, y, w, h);
}

/** When a PDF has no first-page render: a sun over a few horizon lines. */
function emblem(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, pal: Palette, seed: number) {
  const rand = mulberry32(seed);
  ctx.save();
  ctx.fillStyle = pal.accent;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = pal.base;
  ctx.beginPath();
  ctx.arc(x + w * (0.35 + rand() * 0.3), y + h * 0.42, Math.min(w, h) * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = pal.text;
  for (let i = 0; i < 5; i++) {
    ctx.fillRect(x, y + h * (0.62 + i * 0.07), w, Math.max(1.5, h * 0.012 * (5 - i)));
  }
  ctx.restore();
}

/** Text in a condensed serif: the font squeezed horizontally. */
function condensed(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, squeeze: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(squeeze, 1);
  ctx.font = `500 ${size}px Newsreader, Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function badge(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, color: string) {
  ctx.save();
  ctx.font = `600 ${size}px "Inter Tight", Arial, sans-serif`;
  const w = ctx.measureText('PDF').width + size * 0.9;
  const h = size * 1.6;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, size / 9);
  ctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PDF', cx, cy + 0.5);
  ctx.restore();
}

/** Splits a title into lines that fit, shrinking the type until it does. */
function wrap(
  ctx: CanvasRenderingContext2D,
  text: string,
  max: number,
  size: number,
  squeeze: number,
  maxLines: number,
) {
  let s = size;
  for (;;) {
    ctx.font = `500 ${s}px Newsreader, Georgia, serif`;
    const lines: string[] = [];
    let line = '';
    for (const w of text.toUpperCase().split(/\s+/)) {
      const next = line ? `${line} ${w}` : w;
      if (ctx.measureText(next).width * squeeze > max && line) {
        lines.push(line);
        line = w;
      } else line = next;
    }
    if (line) lines.push(line);
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width * squeeze));
    if ((lines.length <= maxLines && widest <= max) || s <= 22) return { lines: lines.slice(0, maxLines), size: s };
    s -= 2;
  }
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, max: number, size: number, min: number) {
  let s = size;
  ctx.font = `600 ${s}px "Inter Tight", Arial, sans-serif`;
  while (s > min && ctx.measureText(text).width > max) {
    s -= 1;
    ctx.font = `600 ${s}px "Inter Tight", Arial, sans-serif`;
  }
}

export async function spineImage(book: BookRecord, coverUrl?: string): Promise<string> {
  const key = `spine|${book.id}|${book.color}|${book.title}|${book.author}|${coverUrl ?? ''}`;
  const hit = cache.get(key);
  if (hit) return hit;
  await document.fonts.ready.catch(() => undefined);
  const img = coverUrl ? await loadImage(coverUrl) : null;
  const seed = hashString(book.id);
  const pal = paletteFor(book);

  const W = SPINE_W;
  const H = SPINE_H;
  const { c, ctx } = canvas(W, H);
  ctx.fillStyle = pal.base;
  ctx.fillRect(0, 0, W, H);

  // a crop of the real cover at the top, framed by a thin rule
  const ix = 14;
  const iw = W - 28;
  const ih = iw * 1.05;
  if (img) coverCrop(ctx, img, ix, 16, iw, ih);
  else emblem(ctx, ix, 16, iw, ih, pal, seed);
  ctx.strokeStyle = pal.text;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(ix, 16, iw, ih);
  ctx.fillStyle = pal.accent;
  ctx.fillRect(ix, 16 + ih + 8, iw, 5);

  // the title, running down the spine
  ctx.save();
  ctx.fillStyle = pal.text;
  ctx.translate(W / 2 + 4, 16 + ih + 30 + (H - ih - 170) / 2);
  ctx.rotate(Math.PI / 2);
  ctx.textBaseline = 'middle';
  const title = book.title.toUpperCase();
  const room = H - ih - 200;
  let size = 58;
  ctx.font = `500 ${size}px Newsreader, Georgia, serif`;
  while (size > 18 && ctx.measureText(title).width * 0.72 > room) {
    size -= 1;
    ctx.font = `500 ${size}px Newsreader, Georgia, serif`;
  }
  let shown = title;
  while (shown.length > 1 && ctx.measureText(shown + '…').width * 0.72 > room) shown = shown.slice(0, -1);
  if (shown !== title) shown = shown.trimEnd() + '…';
  condensed(ctx, shown, 0, 0, size, 0.72);
  ctx.restore();

  // surname and badge at the foot
  const name = surname(book.author) || 'FOLIO';
  ctx.fillStyle = pal.text;
  fitFont(ctx, name, W - 24, 15, 8);
  ctx.textAlign = 'center';
  ctx.fillText(name, W / 2, H - 92);
  ctx.fillStyle = pal.accent;
  ctx.fillRect(ix, H - 76, iw, 3);
  badge(ctx, W / 2, H - 40, 16, pal.text);

  wear(ctx, W, H, seed);
  const url = c.toDataURL('image/png');
  cache.set(key, url);
  return url;
}

/** A typeset cover in the book's colours, for PDFs whose first page could not be rendered. */
export async function fallbackCover(book: BookRecord): Promise<string> {
  const key = `cover|${book.id}|${book.color}|${book.title}|${book.author}`;
  const hit = cache.get(key);
  if (hit) return hit;
  await document.fonts.ready.catch(() => undefined);
  const seed = hashString(book.id);
  const pal = paletteFor(book);

  const W = COVER_W;
  const H = COVER_H;
  const { c, ctx } = canvas(W, H);
  ctx.fillStyle = pal.base;
  ctx.fillRect(0, 0, W, H);

  // header line
  const sn = surname(book.author);
  const header = (sn ? `A ${sn} BOOK` : 'FROM YOUR LIBRARY').split('').join(' ');
  ctx.fillStyle = pal.text;
  fitFont(ctx, header, W - 64, 14, 9);
  ctx.textAlign = 'center';
  ctx.fillText(header, W / 2, 46);
  ctx.fillRect(32, 62, W - 64, 1.5);

  // big condensed serif title
  const t = wrap(ctx, book.title, W - 64, 104, 0.7, 3);
  let y = 62 + t.size * 0.98;
  for (const line of t.lines) {
    condensed(ctx, line, W / 2, y, t.size, 0.7);
    y += t.size * 0.92;
  }

  // an emblem fills the rest, down to the foot
  const top = y - t.size * 0.55 + 22;
  const bottom = H - 92;
  emblem(ctx, 32, top, W - 64, bottom - top, pal, seed);
  ctx.strokeStyle = pal.text;
  ctx.lineWidth = 2;
  ctx.strokeRect(32, top, W - 64, bottom - top);

  // foot: author on the left, badge on the right
  const author = (book.author || 'Unknown author').toUpperCase();
  ctx.fillStyle = pal.text;
  fitFont(ctx, author, W - 170, 14, 8);
  ctx.textAlign = 'left';
  ctx.fillText(author, 32, H - 44);
  ctx.fillStyle = pal.accent;
  ctx.fillRect(32, H - 70, 60, 4);
  badge(ctx, W - 66, H - 50, 22, pal.text);

  wear(ctx, W, H, seed + 1);
  const url = c.toDataURL('image/png');
  cache.set(key, url);
  return url;
}
