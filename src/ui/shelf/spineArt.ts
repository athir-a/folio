import type { BookRecord } from '../../db/libraryDb';
import { hexToRgb, rgbToHsl } from '../../lib/color';
import { hashString, mulberry32 } from '../../lib/random';

/**
 * Box art for each book, drawn on a canvas like a worn printed cardboard box:
 * - spine (142:840): small illustration at the top, the title running vertically in a
 *   condensed serif, the author's surname, and a boxed badge at the foot;
 * - cover (474:900): a header line, a big condensed serif title, a screen-print style
 *   illustration made from the PDF's first page, and a badge in the corner.
 * Swap this module out to use hand-made art.
 */

export const SPINE_W = 142;
export const SPINE_H = 840;
export const COVER_W = 474;
export const COVER_H = 900;
const DPR = 2;

const INK = '#141414';
const CREAM = '#ede3cf';
const COBALT = '#1f3fb0';
const VERMILION = '#c8452c';

const cache = new Map<string, string>();
const images = new Map<string, Promise<HTMLImageElement | null>>();

/** Warm books print in vermilion, cool ones in cobalt. */
function accentFor(book: BookRecord) {
  const [r, g, b] = hexToRgb(book.color);
  const { h, s } = rgbToHsl(r, g, b);
  if (s < 0.12) return hashString(book.id) % 2 ? COBALT : VERMILION;
  return h < 70 || h > 300 ? VERMILION : COBALT;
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
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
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

/** Scuffed cardboard: speckle, soft blotches and darkened, worn edges. */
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
    g.addColorStop(0, `rgba(255,250,235,${0.08 + rand() * 0.1})`);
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
    g.addColorStop(0, 'rgba(60,40,20,.28)');
    g.addColorStop(1, 'rgba(60,40,20,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  // rubbed-off corners
  ctx.globalAlpha = 0.35;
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

/**
 * Draws an image into a box as a three-colour screen print (ink, accent, cream),
 * cropped to fill like object-fit: cover.
 */
function screenPrint(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: string,
) {
  const { c: tmp, ctx: t } = canvas(w, h);
  const scale = Math.max(w / img.width, h / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  t.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  const data = t.getImageData(0, 0, tmp.width, tmp.height);
  const px = data.data;
  const inkC = hexToRgb(INK);
  const accC = hexToRgb(accent);
  const crC = hexToRgb(CREAM);
  for (let i = 0; i < px.length; i += 4) {
    const l = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) / 255;
    // a little ordered dither keeps the posterised bands from looking flat
    const d = (((i / 4) % 4) / 4 - 0.375) * 0.08;
    const c = l + d < 0.3 ? inkC : l + d < 0.66 ? accC : crC;
    px[i] = c[0];
    px[i + 1] = c[1];
    px[i + 2] = c[2];
    px[i + 3] = 255;
  }
  t.putImageData(data, 0, 0);
  ctx.drawImage(tmp, x, y, w, h);
}

/** When a PDF has no first-page render: a sun over a few horizon lines. */
function emblem(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: string,
  seed: number,
) {
  const rand = mulberry32(seed);
  ctx.save();
  ctx.fillStyle = CREAM;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(x + w * (0.35 + rand() * 0.3), y + h * 0.42, Math.min(w, h) * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = INK;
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

function badge(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  ctx.save();
  ctx.font = `600 ${size}px "Inter Tight", Arial, sans-serif`;
  const w = ctx.measureText('PDF').width + size * 0.9;
  const h = size * 1.6;
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1, size / 9);
  ctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
  ctx.fillStyle = INK;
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
  const accent = accentFor(book);

  const W = SPINE_W;
  const H = SPINE_H;
  const { c, ctx } = canvas(W, H);
  ctx.fillStyle = CREAM;
  ctx.fillRect(0, 0, W, H);

  // small illustration at the top, framed by a thin ink rule
  const ix = 14;
  const iw = W - 28;
  const ih = iw * 1.05;
  if (img) screenPrint(ctx, img, ix, 16, iw, ih, accent);
  else emblem(ctx, ix, 16, iw, ih, accent, seed);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(ix, 16, iw, ih);
  ctx.fillStyle = accent;
  ctx.fillRect(ix, 16 + ih + 8, iw, 5);

  // the title, running down the spine
  ctx.save();
  ctx.fillStyle = INK;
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
  ctx.fillStyle = INK;
  fitFont(ctx, name, W - 24, 15, 8);
  ctx.textAlign = 'center';
  ctx.fillText(name, W / 2, H - 92);
  ctx.fillStyle = accent;
  ctx.fillRect(ix, H - 76, iw, 3);
  badge(ctx, W / 2, H - 40, 16);

  wear(ctx, W, H, seed);
  const url = c.toDataURL('image/png');
  cache.set(key, url);
  return url;
}

export async function coverImage(book: BookRecord, coverUrl?: string): Promise<string> {
  const key = `cover|${book.id}|${book.color}|${book.title}|${book.author}|${coverUrl ?? ''}`;
  const hit = cache.get(key);
  if (hit) return hit;
  await document.fonts.ready.catch(() => undefined);
  const img = coverUrl ? await loadImage(coverUrl) : null;
  const seed = hashString(book.id);
  const accent = accentFor(book);

  const W = COVER_W;
  const H = COVER_H;
  const { c, ctx } = canvas(W, H);
  ctx.fillStyle = CREAM;
  ctx.fillRect(0, 0, W, H);

  // header line, like "A ... FILM" on a box
  const sn = surname(book.author);
  const header = (sn ? `A ${sn} BOOK` : 'FROM YOUR LIBRARY').split('').join(' ');
  ctx.fillStyle = INK;
  fitFont(ctx, header, W - 64, 14, 9);
  ctx.textAlign = 'center';
  ctx.fillText(header, W / 2, 46);
  ctx.fillRect(32, 62, W - 64, 1.5);

  // big condensed serif title
  const t = wrap(ctx, book.title, W - 64, 92, 0.7, 3);
  let y = 62 + t.size * 0.98;
  for (const line of t.lines) {
    condensed(ctx, line, W / 2, y, t.size, 0.7);
    y += t.size * 0.92;
  }

  // the illustration fills the rest, down to the foot
  const top = y - t.size * 0.55 + 22;
  const bottom = H - 92;
  if (img) screenPrint(ctx, img, 32, top, W - 64, bottom - top, accent);
  else emblem(ctx, 32, top, W - 64, bottom - top, accent, seed);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(32, top, W - 64, bottom - top);

  // foot: author on the left, badge on the right
  const author = (book.author || 'Unknown author').toUpperCase();
  ctx.fillStyle = INK;
  fitFont(ctx, author, W - 170, 14, 8);
  ctx.textAlign = 'left';
  ctx.fillText(author, 32, H - 44);
  ctx.fillStyle = accent;
  ctx.fillRect(32, H - 70, 60, 4);
  badge(ctx, W - 66, H - 50, 22);

  wear(ctx, W, H, seed + 1);
  const url = c.toDataURL('image/png');
  cache.set(key, url);
  return url;
}
