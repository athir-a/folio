import type { BookRecord } from "../../db/libraryDb";
import { hexToRgb, rgbToHex, rgbToHsl, hslToHex } from "../../lib/color";

/**
 * Procedural book art, drawn on a canvas so every PDF gets a cloth spine that
 * suits the sunset scene. Swap this module out to use hand-made art.
 */

const SPINE_W = 142;
const SPINE_H = 840;
const DPR = 2;
const cache = new Map<string, string>();

/** Pulls a book's colour toward warm, slightly muted cloth tones. */
export function clothColor(hex: string): {
  base: string;
  dark: string;
  light: string;
  ink: string;
} {
  const [r, g, b] = hexToRgb(hex);
  const hsl = rgbToHsl(r, g, b);
  const s = Math.min(0.55, Math.max(0.18, hsl.s * 0.75));
  const l = Math.min(0.48, Math.max(0.24, hsl.l));
  const base = hslToHex({ h: hsl.h, s, l });
  const dark = hslToHex({ h: hsl.h, s, l: l * 0.62 });
  const light = hslToHex({ h: hsl.h, s: s * 0.8, l: Math.min(0.7, l + 0.16) });
  return { base, dark, light, ink: "#f6ead6" };
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w * DPR;
  c.height = h * DPR;
  const ctx = c.getContext("2d")!;
  ctx.scale(DPR, DPR);
  return { c, ctx };
}

/** Fine linen texture over a filled area. */
function weave(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.save();
  ctx.globalAlpha = 0.06;
  ctx.fillStyle = "#000";
  for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
  ctx.globalAlpha = 0.04;
  ctx.fillStyle = "#fff";
  for (let x = 0; x < w; x += 3) ctx.fillRect(x, 0, 1, h);
  ctx.restore();
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  max: number,
  size: number,
  font: (s: number) => string,
) {
  let s = size;
  ctx.font = font(s);
  while (s > 10 && ctx.measureText(text).width > max) {
    s -= 1;
    ctx.font = font(s);
  }
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > max)
    t = t.slice(0, -1);
  return t.trimEnd() + "…";
}

export async function spineImage(book: BookRecord): Promise<string> {
  const key = `${book.id}|${book.color}|${book.title}`;
  const hit = cache.get(key);
  if (hit) return hit;
  await document.fonts.ready.catch(() => undefined);

  const { c, ctx } = canvas(SPINE_W, SPINE_H);
  const col = clothColor(book.color);

  // cloth, rounded by light falling across the curve of the spine
  ctx.fillStyle = col.base;
  ctx.fillRect(0, 0, SPINE_W, SPINE_H);
  const round = ctx.createLinearGradient(0, 0, SPINE_W, 0);
  round.addColorStop(0, "rgba(0,0,0,.38)");
  round.addColorStop(0.22, "rgba(255,255,255,.06)");
  round.addColorStop(0.55, "rgba(255,255,255,.12)");
  round.addColorStop(1, "rgba(0,0,0,.42)");
  ctx.fillStyle = round;
  ctx.fillRect(0, 0, SPINE_W, SPINE_H);
  weave(ctx, SPINE_W, SPINE_H);

  // gilt bands near head and tail
  const gilt = "#d9b26a";
  ctx.fillStyle = gilt;
  for (const y of [54, 62, SPINE_H - 66, SPINE_H - 58])
    ctx.fillRect(14, y, SPINE_W - 28, y % 2 ? 2 : 3);

  // title, set vertically
  ctx.save();
  ctx.translate(SPINE_W / 2 + 6, SPINE_H / 2);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = col.ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const title = fitText(
    ctx,
    book.title,
    SPINE_H - 260,
    46,
    (s) => `400 ${s}px Newsreader, Georgia, serif`,
  );
  ctx.fillText(title, -40, 0);
  ctx.restore();

  // author, in small caps under the head band
  if (book.author) {
    ctx.save();
    ctx.translate(SPINE_W / 2, 130);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = gilt;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const author = fitText(
      ctx,
      book.author.toUpperCase(),
      120,
      17,
      (s) => `600 ${s}px "Inter Tight", Arial, sans-serif`,
    );
    ctx.fillText(author, 0, 0);
    ctx.restore();
  }

  // page count at the foot
  ctx.fillStyle = gilt;
  ctx.font = '600 17px "Inter Tight", Arial, sans-serif';
  ctx.textAlign = "center";
  ctx.fillText(String(book.pageCount), SPINE_W / 2, SPINE_H - 22);

  const url = c.toDataURL("image/png");
  cache.set(key, url);
  return url;
}

/** A typeset cover for PDFs whose first page could not be rendered. */
export async function fallbackCover(book: BookRecord): Promise<string> {
  const key = `cover|${book.id}|${book.color}|${book.title}`;
  const hit = cache.get(key);
  if (hit) return hit;
  await document.fonts.ready.catch(() => undefined);

  const W = 420;
  const H = 592;
  const { c, ctx } = canvas(W, H);
  const col = clothColor(book.color);
  ctx.fillStyle = col.base;
  ctx.fillRect(0, 0, W, H);
  weave(ctx, W, H);
  ctx.strokeStyle = "#d9b26a";
  ctx.lineWidth = 2;
  ctx.strokeRect(26, 26, W - 52, H - 52);
  ctx.fillStyle = col.ink;
  ctx.textAlign = "center";

  // wrap the title over up to four lines
  ctx.font = "400 40px Newsreader, Georgia, serif";
  const words = book.title.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > W - 110 && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  lines.slice(0, 4).forEach((l, i) => ctx.fillText(l, W / 2, 200 + i * 50));

  if (book.author) {
    ctx.fillStyle = "#d9b26a";
    ctx.font = '600 16px "Inter Tight", Arial, sans-serif';
    ctx.fillText(book.author.toUpperCase(), W / 2, H - 80);
  }
  const url = c.toDataURL("image/png");
  cache.set(key, url);
  return url;
}

/** Page-edge colour for the fore-edge of the book box. */
export const PAGE_EDGE = rgbToHex(236, 226, 204);
