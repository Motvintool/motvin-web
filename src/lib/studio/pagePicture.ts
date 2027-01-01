/**
 * What a file looks like in My files, like Figma's: its first page's canvas, every artboard and loose layer where it is,
 * zoomed to fit; or the artboard set as its thumbnail, filling the card.
 */
import { canvasSvg, type Placed } from './canvasView';
import { iconSize } from './edit';
import type { StudioFile, StudioFrame } from './files';
import { firstPageOf } from './firstPage';
import { setPlaces } from './setBox';
import { turnedBounds } from './setLook';

type Drawn = Pick<StudioFile, 'source' | 'frames' | 'pages' | 'pageId' | 'thumbId'>;
/** `fill`: a view of the canvas, as big as the card. (Pictures made before that are one drawing, shown small.) */
export type PagePicture = { source: string; fill?: boolean };

/** What the picture is made of. */
export function pictured(f: Drawn): { thumb?: StudioFrame; list: StudioFrame[] } {
  if (f.thumbId) {
    const thumb = [...(f.frames ?? []), ...(f.pages ?? []).flatMap((p) => p.frames)].find((x) => x.id === f.thumbId);
    if (thumb) return { thumb, list: [thumb] };
  }
  const first = firstPageOf(f);
  return { list: (!first || first.id === f.pageId ? f.frames : first.frames) ?? [] };
}

/** A card's picture is 14:9, as the card (`.sth-thumb`); as Figma's, the page is zoomed out until this much is left on its tightest side (12 of 381). */
const SHAPE = 14 / 9;
const ROOM = 12 / 381;

export function pagePicture(f: Drawn): PagePicture {
  const { thumb, list } = pictured(f);
  const all: Pick<StudioFrame, 'id' | 'source' | 'x' | 'y' | 'free'>[] = list.length ? list : [{ id: '', source: f.source, x: 0, y: 0 }];
  // From the back: artboards, then loose layers.
  const placed: Placed[] = [...all.filter((x) => !x.free), ...all.filter((x) => x.free)].map((x) => ({
    id: x.id,
    source: x.source,
    x: x.x,
    y: x.y,
    ...iconSize(x.source),
    free: x.free,
  }));
  const sets = thumb ? [] : setPlaces(placed);
  const boxes = [...placed.map((x) => [x.x, x.y, x.x + x.w, x.y + x.h]), ...sets.filter((s) => !s.home).map((s) => turnedBounds(s.page, s.angle))];
  const [x1, y1] = [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1]))];
  const [x2, y2] = [Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
  const [w, h] = [x2 - x1, y2 - y1];
  // How much of the canvas shows, across: all of the page with room round it; a thumbnail edge to edge, another shape cut.
  const wide = thumb ? Math.min(w, h * SHAPE) : Math.max(w / (1 - ROOM * 2), h / (1 / SHAPE - ROOM * 2));
  const high = wide / SHAPE;
  const source = canvasSvg(placed, [(x1 + x2 - wide) / 2, (y1 + y2 - high) / 2, wide, high], undefined, 'none', sets);
  // (Nothing drawn on any of them.)
  return source.includes('<g') ? { source, fill: true } : { source: f.source };
}
