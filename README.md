# Folio

A little library at sunset, up on the cliffs. Your books stand on a mossy stone
slab with grass at your feet, dandelion seeds drifting past and dust catching the
light. Drop a PDF in and it falls onto the shelf as a real-looking book, with its
spine and box art drawn from its own cover. Click it and the book swings open,
ink spreads across the page you stopped on, and you're back in your story.

## Why I made this

I read a lot, and physical copies of the books I want are often hard to find. So
I end up with EPUBs and PDFs, and for a long time they just sat in a plain folder
somewhere on my laptop. That works, but it takes all the whimsy out of reading.
A folder of files doesn't feel like a bookshelf.

Folio is my attempt to fix that: a place to keep your books that feels a bit
magical, where opening one feels like taking it off a shelf rather than
double-clicking a file.

## Your books stay on your device

There is no Folio server and no account. Every book you add, its cover, your
reading progress, your highlights and your notes are stored **in your own
browser**, using IndexedDB. Nothing is uploaded anywhere. The site is a set of
static files; once it has loaded, everything happens on your machine.

The same goes for the webcam feature: frames are read into a tiny canvas,
compared, and thrown away. They are never shown, saved or sent anywhere.

(Because the data lives in your browser, clearing your site data for Folio will
also clear your shelf.)

## What it does

- **A shelf that feels like a shelf.** Books stand spine-out on the slab. Scroll,
  drag or use the arrow keys to browse, and the book in front turns in 3D to show
  its cover. With enough books, the shelf wraps around endlessly. Tabs along the
  top jump through titles A–E, F–J and so on.
- **Adding a book is an event.** Drag a PDF anywhere onto the page or use the add
  button. Folio reads the title and author, renders page one as the cover, picks
  a spine colour from the cover's dominant hue, and the book drops onto the slab
  with a chime and a "Volume 7 of your collection" card.
- **A book card.** Selecting a book grows a card out of its cover: the little book
  swings open and ink blots spread across the page until the page you last read
  has formed, along with the chapter you were in and how far through you are.
- **A proper reader.** Page navigation, zoom and fit-to-width, keyboard
  shortcuts (← → to turn pages, Ctrl +/− to zoom, Esc to go back), and Folio
  remembers your page.
- **Highlights and notes.** Select text to highlight it in one of four colours,
  add a comment, or pin a sticky note anywhere on a page. A comments panel lists
  them all in reading order.
- **Turn pages by waving.** Switch on gestures in the reader and wave your hand
  in front of the webcam: sweep left for the next page, right to go back.
- **Sound.** Small chiptune effects for landing a book, opening it and turning
  pages, all synthesised live. There's a mute button.

## Getting started

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production build into dist/
npm run preview  # serve the production build
```

It's a static Vite app, deployed on Vercel (`vercel.json`), but `dist/` can be
hosted anywhere.

## Technologies

| Area                     | What's used                                                        |
| ------------------------ | ------------------------------------------------------------------ |
| App and UI               | React 19, TypeScript, Vite                                         |
| State                    | Zustand (library, annotations, settings stores)                    |
| Storage                  | IndexedDB via `idb`, plus `localStorage` for settings              |
| Reading PDFs             | PDF.js (`pdfjs-dist`) in a web worker, with its text layer         |
| Gesture page turns       | Webcam via `getUserMedia`, OpenCV-style motion detection on Canvas |
| Book art and animations  | Canvas 2D, CSS 3D transforms, a hand-written spring               |
| Scene                    | Layered WebP art, a looping video, SVG particles                   |
| Sound                    | Web Audio API, synthesised square/triangle waves and noise         |
| Fonts                    | Newsreader and Inter Tight, from Google Fonts                      |
| Hosting                  | Vercel (static files only)                                         |

### IndexedDB: the whole library lives in the browser

`src/db/libraryDb.ts` opens a database called `cozy-library` with four object
stores:

| Store         | Holds                                                                 |
| ------------- | --------------------------------------------------------------------- |
| `books`       | Title, author, page count, spine colour, date added, last page read   |
| `files`       | The original PDF, as a `Blob`                                         |
| `covers`      | A JPEG of page one, rendered when the book was added                  |
| `annotations` | Highlights (text rectangles and quote) and sticky notes, per book     |

IndexedDB can hold large binary files, so whole books are stored as they are and
read back with no network involved. Adding a book writes its record, file and
cover in one transaction, so you never end up with half a book. Writes for
things that change often, like your current page or a comment you're typing,
are debounced so the database isn't hit on every keystroke. The schema is
versioned, so annotations were added later without disturbing existing shelves.

### Waving to turn pages: motion detection, OpenCV-style

`src/lib/waveDetector.ts` uses the classic OpenCV motion-detection recipe,
written by hand in about a hundred lines of TypeScript so there's no large
library to download:

1. Grab a webcam frame and shrink it to 80×60 pixels on a canvas, around 30
   times a second.
2. Convert it to greyscale.
3. Take the absolute difference from the previous frame (frame differencing).
4. Threshold the difference into a binary motion mask.
5. Find the mask's centroid, which is roughly where your hand is.
6. If the centroid sweeps far enough across the frame, mostly in one direction,
   within 0.7 seconds, that's a wave. A short cooldown stops one wave from
   turning two pages.

Frames where almost nothing moved are ignored as noise, and frames where most
of the picture changed are ignored too (that's the camera adjusting its exposure
or being bumped, not a hand). The image is mirrored so "left" means your left.

### PDF.js: reading the books

`src/pdf/pdf.ts` loads PDF.js with its worker so parsing never blocks the UI.
When a book is added, Folio reads its metadata (and falls back to the file name
when the title is junk like "Microsoft Word - doc1.docx"), renders page one as
the cover, and samples the cover's colours to find its most common strong hue
for the spine. The outline (bookmarks) is used to show which chapter you're in.
In the reader, PDF.js's text layer makes text selectable for highlights and
copying.

### Drawing the books

There are no per-book image files. `src/ui/shelf/spineArt.ts` paints each spine on
a canvas like a worn printed box: a crop of the real cover, the title in a
condensed serif, the author's surname and a badge, in colours taken from the
cover. `src/ui/shelf/carousel.ts` is a framework-free 3D carousel driven by a
single spring. `src/ui/shelf/InkVeil.tsx` draws the ink effect: wobbly blots,
each shaped by a few overlapping sine waves, cut through a sheet of blank paper
until the page underneath shows. Animations respect `prefers-reduced-motion`.

## Project structure

```
src/
├── main.tsx, App.tsx       Entry point; layers the scene, shelf, reader and overlays
├── state/                  Zustand stores, the single source of truth
│   ├── libraryStore.ts     Books: addFiles, openBook, closeBook, setLastPage, removeBook…
│   ├── annotationStore.ts  Highlights and notes for the open book
│   └── settingsStore.ts    Sound and gestures on/off (saved in localStorage)
├── db/libraryDb.ts         IndexedDB: books, files, covers, annotations
├── pdf/pdf.ts              PDF.js setup, metadata, cover render, spine colour, chapters
├── lib/
│   ├── waveDetector.ts     Webcam wave detection
│   ├── sfx.ts              Synthesised sound effects
│   ├── color.ts            Colour conversion and the cosy palette
│   └── random.ts           Seeded random and string hashing
├── ui/
│   ├── scene/Scene.tsx     The cliff-top backdrop, video, dust, seeds and grass
│   ├── shelf/              Library, carousel, spine art, book card, ink veil, cursor
│   ├── reader/             Reader, PDF viewer, pages, comments panel, gesture panel
│   └── common/             Drag-and-drop overlay, toasts, settings buttons
└── styles/global.css
public/scene/               Backdrop art, slab, grass and the looping video
```

The UI never talks to IndexedDB or PDF.js directly; it calls actions on the
stores. That's why the wave detector was easy to add: it only calls the same
"next page" and "previous page" actions the buttons do. Any future input method
can plug in the same way.
