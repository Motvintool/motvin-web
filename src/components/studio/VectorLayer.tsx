'use client';

import { useEffect, useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { loadPaper, paperNow, type PaperLib } from '@/lib/studio/boolean';
import type { Point } from '@/lib/studio/pathData';
import { applyWidths, buildShapes, faceRegions, isPainted, paintFaces, paintRegions, widthInfo, type Face, type WidthStop } from '@/lib/studio/regions';
import { deletePoint, markCutSpot, setAttrsOn, separateCut } from '@/lib/studio/edit';
import { isSmoothPoint, setPointSmooth } from '@/lib/studio/points';
import { shapeHandles } from '@/lib/studio/shapes';
import { attr, parseSvg, type SvgDoc } from '@/lib/studio/svgDoc';
import {
  bendSegment,
  cutAfter,
  crossings,
  cutSpot,
  cuttablePoints,
  eraseSegment,
  insertPointAt,
  insidePolygon,
  nearestOn,
  normalizePath,
  pieceD,
  piecesOf,
  pointOn,
  setPathSegs,
  type Piece,
} from '@/lib/studio/vector';
import type { Selection } from './StudioCanvas';

/** The tools of vector edit mode, like Figma's bar: Move, Lasso, Paint, Bend, Cut, Erase, Shape builder, Variable width. */
export type VectorTool = 'move' | 'lasso' | 'paint' | 'bend' | 'cut' | 'erase' | 'builder' | 'width';

type Props = {
  doc: SvgDoc;
  selection: Selection;
  tool: VectorTool;
  /** viewBox units per screen pixel, and one icon pixel. */
  unit: number;
  step: number;
  /** The whole canvas area in viewBox units (for the lasso's catch area). */
  area: [number, number, number, number];
  toSvg: (e: { clientX: number; clientY: number }) => Point;
  onSelect: (selection: Selection) => void;
  onBeginEdit: () => string;
  onLive: (source: string) => void;
};

/** Follows the pointer until it's released, wherever it goes. */
function follow(move: (e: PointerEvent) => void, up: (e: PointerEvent) => void) {
  const onUp = (e: PointerEvent) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    up(e);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

/** Paths in the selection that the segment tools work on (not variable-width outlines). */
function editablePaths(doc: SvgDoc, ids: number[]) {
  return ids.map((id) => doc.nodes[id]).filter((n) => n?.tag === 'path' && attr(n, 'data-vw-d') === undefined);
}

export function VectorLayer({ doc, selection, tool, unit, step, area, toSvg, onSelect, onBeginEdit, onLive }: Props) {
  const [paper, setPaper] = useState<PaperLib | null>(paperNow());
  useEffect(() => {
    if (!paper) void loadPaper().then(setPaper);
  }, [paper]);

  const [hoverSeg, setHoverSeg] = useState<{ id: number; index: number; at: Point; before?: number; after?: number; pc?: Piece } | null>(null);
  const [lasso, setLasso] = useState<Point[] | null>(null);
  const [hoverFace, setHoverFace] = useState<number | null>(null);
  const [chosen, setChosen] = useState<number[] | null>(null);
  const [removing, setRemoving] = useState(false);
  /** The pointer's path while dragging across areas, drawn live so you can see where the drag went. */
  const [trail, setTrail] = useState<Point[] | null>(null);
  const [ghost, setGhost] = useState<{ p: Point; n: Point; w: number } | null>(null);
  /** Cut's drag line, like Figma's: from where the drag started to the pointer, and where it crosses the paths. */
  const [slice, setSlice] = useState<{ a: Point; b: Point; hits: Point[] } | null>(null);
  /** The point Cut would split the path at, under the pointer. */
  const [hoverPt, setHoverPt] = useState<{ id: number; index: number; at: Point } | null>(null);

  const ids = selection.ids;

  /* ------------------------------------------------ segments (bend, cut, erase) */
  const segTool = tool === 'bend' || tool === 'cut' || tool === 'erase';
  const segments = useMemo(() => {
    if (!segTool) return [];
    return editablePaths(doc, ids).flatMap((n) => piecesOf(normalizePath(attr(n, 'd') ?? '')).map((pc) => ({ id: n.id, pc })));
  }, [segTool, doc, ids]);

  const nearestSeg = (src: string, at: Point, within: number) => {
    const d = parseSvg(src);
    let best: { id: number; pc: Piece; t: number; dist: number } | null = null;
    for (const n of editablePaths(d, ids)) {
      for (const pc of piecesOf(normalizePath(attr(n, 'd') ?? ''))) {
        const hit = nearestOn(pc, at);
        if (hit.dist <= within && (!best || hit.dist < best.dist)) best = { id: n.id, pc, t: hit.t, dist: hit.dist };
      }
    }
    return best;
  };

  /** Every spot where a straight line from `a` to `b` crosses the selected paths. */
  const sliceHits = (a: Point, b: Point) => segments.flatMap(({ id, pc }) => crossings(pc, a, b).map((t) => ({ id, at: pointOn(pc, t) })));

  /** Cuts the paths everywhere the line crosses them; each cut piece becomes its own layer, like a click cut. */
  const sliceAlong = (a: Point, b: Point) => {
    const hits = sliceHits(a, b);
    if (!hits.length) return;
    let src = onBeginEdit();
    let sel = [...ids];
    // Highest layer first, so the layers split off after it don't move the ones still to cut.
    for (const id of [...new Set(hits.map((h) => h.id))].sort((x, y) => y - x)) {
      const spots = hits.filter((h) => h.id === id).map((h) => h.at);
      for (const spot of spots) {
        // Find the spot again in the path as it is now (earlier cuts renumber its pieces).
        const segs = normalizePath(attr(parseSvg(src).nodes[id], 'd') ?? '');
        let best: { pc: Piece; t: number; dist: number } | null = null;
        for (const pc of piecesOf(segs)) {
          const hit = nearestOn(pc, spot);
          if (!best || hit.dist < best.dist) best = { pc, t: hit.t, dist: hit.dist };
        }
        if (!best || best.dist > unit) continue;
        const ins = insertPointAt(segs, best.pc.index, best.t);
        src = setPathSegs(src, id, cutAfter(ins.segs, ins.at));
        markCutSpot(spot);
      }
      const res = separateCut(src, id, spots);
      const added = (res.select?.length ?? 1) - 1;
      src = res.source;
      sel = sel.map((k) => (k > id ? k + added : k));
      for (let k = 1; k <= added; k++) sel.push(id + k);
    }
    onLive(src);
    onSelect({ ids: [...new Set(sel)].sort((x, y) => x - y), point: null });
  };

  /**
   * Cut by dragging, like Figma: drag a line across the paths and they're cut wherever it crosses (Shift keeps it
   * straight or at 45°). A press without a drag does `onClick` instead.
   */
  const startSlice = (e: ReactPointerEvent, onClick?: () => void) => {
    const a = toSvg(e);
    let b: Point = a;
    let moved = false;
    setHoverSeg(null);
    const aim = (ev: { clientX: number; clientY: number; shiftKey: boolean }): Point => {
      const p = toSvg(ev);
      if (!ev.shiftKey) return p;
      const len = Math.hypot(p[0] - a[0], p[1] - a[1]);
      const ang = Math.round(Math.atan2(p[1] - a[1], p[0] - a[0]) / (Math.PI / 4)) * (Math.PI / 4);
      return [a[0] + len * Math.cos(ang), a[1] + len * Math.sin(ang)];
    };
    follow(
      (ev) => {
        b = aim(ev);
        if (!moved && Math.hypot(b[0] - a[0], b[1] - a[1]) < unit * 4) return;
        moved = true;
        setSlice({ a, b, hits: sliceHits(a, b).map((h) => h.at) });
      },
      () => {
        setSlice(null);
        if (moved) sliceAlong(a, b);
        else onClick?.();
      },
    );
  };

  /** The points Cut can split the selected paths at. */
  const cutPoints = useMemo(
    () => (tool === 'cut' ? editablePaths(doc, ids).flatMap((n) => cuttablePoints(normalizePath(attr(n, 'd') ?? '')).map((p) => ({ id: n.id, ...p }))) : []),
    [tool, doc, ids],
  );

  /** Bend and Erase work on points too, like Figma: Bend switches a point between sharp and smooth, Erase removes it. */
  const toolPoints = useMemo(
    () =>
      tool === 'bend' || tool === 'erase'
        ? editablePaths(doc, ids).flatMap((n) =>
            shapeHandles(n)
              .filter((h) => h.kind === 'point')
              .map((h) => ({ id: n.id, key: h.key, at: h.at })),
          )
        : [],
    [tool, doc, ids],
  );
  const [hoverTp, setHoverTp] = useState<{ id: number; key: string; at: Point } | null>(null);
  const onToolPoint = (p: { id: number; key: string }) => {
    const node = doc.nodes[p.id];
    if (!node) return;
    if (tool === 'bend') {
      const d0 = attr(node, 'd') ?? '';
      const index = Number(p.key.split(':')[0]);
      const d = setPointSmooth(d0, index, !isSmoothPoint(d0, index));
      if (d && d !== d0) onLive(setAttrsOn(onBeginEdit(), [p.id], { d }));
    } else {
      const out = deletePoint(onBeginEdit(), p.id, p.key);
      onLive(out);
      // A path erased away entirely leaves the selection (and the ones after it move up a place).
      const after = parseSvg(out);
      if (after.shapes.length < doc.shapes.length) onSelect({ ids: ids.filter((k) => k !== p.id).map((k) => (k > p.id ? k - 1 : k)), point: null });
    }
    setHoverTp(null);
  };

  /** Cut at a point, like Figma: a loop opens there, a line splits in two there, each piece its own layer. */
  const cutAtPoint = (id: number, index: number, spot: Point) => {
    const from = onBeginEdit();
    const segs = normalizePath(attr(parseSvg(from).nodes[id], 'd') ?? '');
    markCutSpot(spot);
    const res = separateCut(setPathSegs(from, id, cutAfter(segs, index)), id, spot);
    onLive(res.source);
    const extra = (res.select?.length ?? 1) - 1;
    onSelect({ ids: [...new Set([...ids.map((k) => (k > id ? k + extra : k)), ...(res.select ?? [id])])].sort((a, b) => a - b), point: null });
    setHoverPt(null);
  };

  /** Click cut: the path opens at the spot (a loop opens there, a line splits in two). */
  const cutHere = (id: number, pc: Piece, t: number, segs: ReturnType<typeof normalizePath>) => {
    const from = onBeginEdit();
    const ins = insertPointAt(segs, pc.index, t);
    const spot = pointOn(pc, t);
    markCutSpot(spot);
    // Each half of the cut line becomes its own layer, like Figma; the vector edit keeps all of them.
    const res = separateCut(setPathSegs(from, id, cutAfter(ins.segs, ins.at)), id, spot);
    onLive(res.source);
    const extra = (res.select?.length ?? 1) - 1;
    onSelect({ ids: [...new Set([...ids.map((k) => (k > id ? k + extra : k)), ...(res.select ?? [id])])].sort((a, b) => a - b), point: null });
    setHoverSeg(null);
  };

  const onSegDown = (e: ReactPointerEvent, id: number, pc: Piece) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const at = toSvg(e);
    // Cut uses the same snapped spot its mark showed, so it cuts exactly where you saw it.
    const { t } = tool === 'cut' ? cutSpot(pc, at, step, e.metaKey || e.ctrlKey) : nearestOn(pc, at);
    const base = doc.source;
    const segs = normalizePath(attr(doc.nodes[id], 'd') ?? '');
    if (tool === 'cut') {
      // A drag from the line cuts along the drag; a click cuts right here.
      startSlice(e, () => cutHere(id, pc, t, segs));
      return;
    }
    if (tool === 'erase') {
      // Erase: the segment goes; keep the button down and sweep over more to erase those too.
      let cur = setPathSegs(onBeginEdit(), id, eraseSegment(segs, pc.index));
      onLive(cur);
      setHoverSeg(null);
      follow(
        (ev) => {
          const hit = nearestSeg(cur, toSvg(ev), unit * 6);
          if (!hit) return;
          const s2 = normalizePath(attr(parseSvg(cur).nodes[hit.id], 'd') ?? '');
          cur = setPathSegs(cur, hit.id, eraseSegment(s2, hit.pc.index));
          onLive(cur);
        },
        () => {
          // A path erased away entirely leaves the selection (and the ones after it move up a place).
          const after = parseSvg(cur);
          const gone = doc.shapes.length - after.shapes.length;
          if (gone > 0) onSelect({ ids: ids.filter((k) => after.nodes[k]?.tag === 'path'), point: null });
        },
      );
      return;
    }
    // Bend: drag the segment; the spot grabbed follows the pointer.
    let from: string | null = null;
    const grabbed = pointOn(pc, t);
    follow(
      (ev) => {
        const p = toSvg(ev);
        if (from === null) {
          if (Math.hypot(p[0] - at[0], p[1] - at[1]) < unit * 2) return;
          from = onBeginEdit();
        }
        const target: Point = [grabbed[0] + p[0] - at[0], grabbed[1] + p[1] - at[1]];
        onLive(setPathSegs(from ?? base, id, bendSegment(segs, pc.index, t, target)));
      },
      () => setHoverSeg(null),
    );
  };

  /* ---------------------------------------------------------------- lasso */
  const onLassoDown = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const pts: Point[] = [toSvg(e)];
    const add = e.shiftKey;
    setLasso(pts);
    follow(
      (ev) => {
        const p = toSvg(ev);
        const last = pts[pts.length - 1];
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) < unit * 2) return;
        pts.push(p);
        setLasso([...pts]);
      },
      () => {
        setLasso(null);
        const owners = ids.length ? ids : doc.shapes.map((n) => n.id);
        const hits = owners.flatMap((id) =>
          doc.nodes[id]
            ? shapeHandles(doc.nodes[id])
                .filter((h) => h.kind === 'point' && insidePolygon(h.at, pts))
                .map((h) => ({ id, key: h.key }))
            : [],
        );
        const had = add ? (selection.points ?? (selection.point ? [selection.point] : [])) : [];
        const all = [...had, ...hits.filter((h) => !had.some((x) => x.id === h.id && x.key === h.key))];
        const idsOut = ids.length ? ids : [...new Set(all.map((p) => p.id))];
        onSelect({ ids: idsOut, point: all[0] ?? null, points: all.length > 1 ? all : undefined });
      },
    );
  };

  /* --------------------------------------------------- areas (paint, shape builder) */
  const faceTool = tool === 'paint' || tool === 'builder';
  const faces: Face[] = useMemo(() => {
    if (!faceTool || !paper) return [];
    try {
      return tool === 'paint' ? paintRegions(paper, doc.source, ids) : faceRegions(paper, doc.source, ids);
    } catch {
      return [];
    }
  }, [faceTool, tool, paper, doc.source, ids]);

  const faceAt = (ev: { clientX: number; clientY: number }) => {
    const el = (document.elementFromPoint(ev.clientX, ev.clientY) as Element | null)?.closest('[data-face]');
    return el ? Number(el.getAttribute('data-face')) : null;
  };

  const onFaceDown = (e: ReactPointerEvent, index: number) => {
    if (e.button !== 0 || !paper) return;
    e.stopPropagation();
    if (tool === 'paint') {
      // Like Figma's paint bucket: click an area to fill it (or a filled one to clear it), or drag across areas to
      // fill them all, or clear them all when the drag starts on a filled one. Option always clears.
      const clear = e.altKey || isPainted(paper, doc.source, faces[index]);
      const painted = [index];
      setRemoving(clear);
      setChosen([...painted]);
      const path: Point[] = [toSvg(e)];
      setTrail([...path]);
      follow(
        (ev) => {
          path.push(toSvg(ev));
          setTrail([...path]);
          const f = faceAt(ev);
          if (f !== null && !painted.includes(f)) {
            painted.push(f);
            setChosen([...painted]);
          }
        },
        () => {
          setChosen(null);
          setTrail(null);
          const result = paintFaces(paper, onBeginEdit(), ids, painted.map((i) => faces[i]).filter(Boolean), clear ? 'clear' : 'fill');
          onLive(result.source);
          onSelect({ ids: result.select ?? ids, point: null });
        },
      );
      return;
    }
    // Shape builder: drag across areas to merge them; with Option, to remove them.
    const remove = e.altKey;
    const picked = [index];
    setRemoving(remove);
    setChosen([...picked]);
    const path: Point[] = [toSvg(e)];
    setTrail([...path]);
    follow(
      (ev) => {
        path.push(toSvg(ev));
        setTrail([...path]);
        const f = faceAt(ev);
        if (f !== null && !picked.includes(f)) {
          picked.push(f);
          setChosen([...picked]);
        }
      },
      () => {
        setChosen(null);
        setTrail(null);
        const result = buildShapes(paper, onBeginEdit(), ids, picked.map((i) => faces[i]).filter(Boolean), remove ? 'remove' : 'merge');
        onLive(result.source);
        onSelect({ ids: result.select ?? [], point: null });
      },
    );
  };

  /* ------------------------------------------------------------ variable width */
  const widthNode = tool === 'width' && ids.length === 1 ? doc.nodes[ids[0]] : undefined;
  const info = widthNode ? widthInfo(doc, widthNode) : null;
  const centerD: string | null = widthNode ? (attr(widthNode, 'data-vw-d') ?? attr(widthNode, 'd') ?? null) : null;
  const center = useMemo(() => {
    if (!paper || !centerD) return null;
    const cp = new paper.CompoundPath({ pathData: centerD, insert: false });
    const kids = cp.children as paper.Path[];
    const lengths = kids.map((k) => k.length);
    return { cp, kids, lengths, total: lengths.reduce((a, b) => a + b, 0) || 1 };
  }, [paper, centerD]);

  /** Point and side direction at `t` (0–1) along the centre line. */
  const along = (t: number): { p: Point; n: Point } | null => {
    if (!center) return null;
    let o = t * center.total;
    for (let i = 0; i < center.kids.length; i++) {
      if (o <= center.lengths[i] || i === center.kids.length - 1) {
        const k = center.kids[i];
        const at = Math.min(Math.max(o, 0), center.lengths[i]);
        const p = k.getPointAt(at);
        const n = k.getNormalAt(at).normalize();
        return { p: [p.x, p.y], n: [n.x, n.y] };
      }
      o -= center.lengths[i];
    }
    return null;
  };
  /** Nearest spot on the centre line, as t (0–1). */
  const locate = (p: Point): number | null => {
    if (!center || !paper) return null;
    const loc = center.cp.getNearestLocation(new paper.Point(p[0], p[1]));
    if (!loc) return null;
    const i = center.kids.indexOf(loc.path as paper.Path);
    const before = center.lengths.slice(0, Math.max(0, i)).reduce((a, b) => a + b, 0);
    return (before + loc.offset) / center.total;
  };

  const startWidth = (e: ReactPointerEvent, t: number, stopIndex: number | null) => {
    if (e.button !== 0 || !paper || !widthNode || !info) return;
    e.stopPropagation();
    const stops: WidthStop[] = info.stops.map((s) => ({ ...s }));
    if (stopIndex !== null && e.altKey) {
      // Option-click a width point to take it away.
      stops.splice(stopIndex, 1);
      onLive(applyWidths(paper, onBeginEdit(), widthNode.id, stops));
      return;
    }
    const idx = stopIndex ?? stops.push({ t, w: info.base }) - 1;
    const id = widthNode.id;
    let from: string | null = null;
    setGhost(null);
    follow(
      (ev) => {
        const here = along(stops[idx].t);
        if (!here) return;
        const p = toSvg(ev);
        if (from === null) from = onBeginEdit();
        let w = 2 * Math.hypot(p[0] - here.p[0], p[1] - here.p[1]);
        if (!(ev.metaKey || ev.ctrlKey)) w = Math.round(w / (step / 4)) * (step / 4);
        stops[idx] = { t: stops[idx].t, w: Math.max(step / 8, Number(w.toFixed(3))) };
        onLive(applyWidths(paper, from, id, stops));
      },
      () => undefined,
    );
  };

  const [ax, ay, aw, ah] = area;
  return (
    <g className={`mvs-vlayer is-${tool}`}>
      {/* Cut: a drag that starts off the lines draws a cut line across them. */}
      {tool === 'cut' && (
        <rect
          x={ax}
          y={ay}
          width={aw}
          height={ah}
          fill="transparent"
          className="mvs-cut-catch"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            startSlice(e);
          }}
        />
      )}
      {tool === 'lasso' && (
        <>
          <rect x={ax} y={ay} width={aw} height={ah} fill="transparent" className="mvs-lasso-catch" onPointerDown={onLassoDown} />
          {lasso && lasso.length > 1 && (
            <polygon points={lasso.map((p) => p.join(',')).join(' ')} className="mvs-lasso" vectorEffect="non-scaling-stroke" pointerEvents="none" />
          )}
        </>
      )}

      {segTool &&
        segments.map(({ id, pc }) => {
          const on = hoverSeg?.id === id && hoverSeg.index === pc.index;
          return (
            <g key={`${id}:${pc.index}`}>
              {on && (
                <path d={pieceD(pc)} className={`mvs-seg-on${tool === 'erase' ? ' is-erase' : ''}`} vectorEffect="non-scaling-stroke" pointerEvents="none" />
              )}
              <path
                d={pieceD(pc)}
                className="mvs-seg-hit"
                fill="none"
                stroke="transparent"
                strokeWidth={unit * 12}
                strokeLinecap="round"
                pointerEvents="stroke"
                onPointerMove={(e) => {
                  if (tool === 'cut') {
                    const c = cutSpot(pc, toSvg(e), step, e.metaKey || e.ctrlKey);
                    setHoverSeg({ id, index: pc.index, at: c.at, before: c.before, after: c.after, pc });
                  } else setHoverSeg({ id, index: pc.index, at: nearestOn(pc, toSvg(e)).at });
                }}
                onPointerLeave={() => setHoverSeg(null)}
                onPointerDown={(e) => onSegDown(e, id, pc)}
              />
            </g>
          );
        })}
      {/* Cut on a point: hover shows a red mark on it, a click splits the path there (a drag still draws a cut line). */}
      {tool === 'cut' &&
        cutPoints.map((p) => (
          <circle
            key={`cp${p.id}:${p.index}`}
            cx={p.at[0]}
            cy={p.at[1]}
            r={unit * 7}
            fill="transparent"
            className="mvs-cut-pt-hit"
            onPointerEnter={() => {
              setHoverSeg(null);
              setHoverPt(p);
            }}
            onPointerMove={() => setHoverSeg(null)}
            onPointerLeave={() => setHoverPt((h) => (h === p ? null : h))}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              startSlice(e, () => cutAtPoint(p.id, p.index, p.at));
            }}
          />
        ))}
      {toolPoints.map((p) => (
        <circle
          key={`tp${p.id}:${p.key}`}
          cx={p.at[0]}
          cy={p.at[1]}
          r={unit * 7}
          fill="transparent"
          className="mvs-cut-pt-hit"
          onPointerEnter={() => {
            setHoverSeg(null);
            setHoverTp(p);
          }}
          onPointerMove={() => setHoverSeg(null)}
          onPointerLeave={() => setHoverTp((h) => (h === p ? null : h))}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            onToolPoint(p);
          }}
        />
      ))}
      {hoverTp && (tool === 'bend' || tool === 'erase') && (
        <g className={`mvs-tool-pt${tool === 'erase' ? ' is-erase' : ''}`} pointerEvents="none">
          <circle cx={hoverTp.at[0]} cy={hoverTp.at[1]} r={unit * 7} vectorEffect="non-scaling-stroke" />
        </g>
      )}
      {tool === 'cut' && hoverPt && !slice && (
        <g className="mvs-cut-mark" pointerEvents="none">
          <circle cx={hoverPt.at[0]} cy={hoverPt.at[1]} r={unit * 7} className="mvs-cut-pt" vectorEffect="non-scaling-stroke" />
          <circle cx={hoverPt.at[0]} cy={hoverPt.at[1]} r={unit * 3.5} className="mvs-cut-dot" vectorEffect="non-scaling-stroke" />
        </g>
      )}
      {tool === 'cut' && hoverSeg?.pc && !slice && !hoverPt && <CutMark seg={hoverSeg as CutHover} unit={unit} step={step} />}
      {/* The drag-cut line, live, with a red dot wherever it will cut. */}
      {slice && (
        <g className="mvs-slice" pointerEvents="none">
          <line x1={slice.a[0]} y1={slice.a[1]} x2={slice.b[0]} y2={slice.b[1]} vectorEffect="non-scaling-stroke" />
          {slice.hits.map((h, i) => (
            <circle key={i} cx={h[0]} cy={h[1]} r={unit * 4} vectorEffect="non-scaling-stroke" />
          ))}
        </g>
      )}

      {faceTool &&
        faces.map((f, i) => (
          <path
            key={`f${i}`}
            d={f.d}
            data-face={i}
            fillRule="evenodd"
            className={`mvs-face${hoverFace === i && !chosen ? ' is-hover' : ''}${chosen?.includes(i) ? (removing ? ' is-remove' : ' is-chosen') : ''}`}
            vectorEffect="non-scaling-stroke"
            onPointerEnter={() => setHoverFace(i)}
            onPointerLeave={() => setHoverFace((h) => (h === i ? null : h))}
            onPointerDown={(e) => onFaceDown(e, i)}
          />
        ))}
      {/* The drag across areas, live: a line from where it started to the pointer, with a dot at each end. */}
      {faceTool && trail && trail.length > 1 && (
        <g className={`mvs-trail${removing ? ' is-remove' : ''}`} pointerEvents="none">
          <polyline points={trail.map((q) => `${q[0]},${q[1]}`).join(' ')} vectorEffect="non-scaling-stroke" />
          {[trail[0], trail[trail.length - 1]].map((q, i) => (
            <circle key={i} cx={q[0]} cy={q[1]} r={unit * 3.5} vectorEffect="non-scaling-stroke" />
          ))}
        </g>
      )}

      {tool === 'width' && info && center && (
        <>
          <path
            d={info.center}
            fill="none"
            stroke="transparent"
            strokeWidth={Math.max(info.base, ...info.stops.map((s) => s.w), unit * 16)}
            strokeLinecap="round"
            pointerEvents="stroke"
            className="mvs-width-catch"
            onPointerMove={(e) => {
              const t = locate(toSvg(e));
              const a = t === null ? null : along(t);
              if (!a || t === null) return setGhost(null);
              const w = info.stops.length || attr(widthNode!, 'data-vw-d') !== undefined ? widthOf(info.base, info.stops, t) : info.base;
              setGhost({ p: a.p, n: a.n, w });
            }}
            onPointerLeave={() => setGhost(null)}
            onPointerDown={(e) => {
              const t = locate(toSvg(e));
              if (t !== null) startWidth(e, t, null);
            }}
          />
          <path d={info.center} className="mvs-width-center" vectorEffect="non-scaling-stroke" pointerEvents="none" />
          {ghost && <WidthBar p={ghost.p} n={ghost.n} w={ghost.w} r={unit * 3.5} ghost />}
          {info.stops.map((s, i) => {
            const a = along(s.t);
            if (!a) return null;
            return <WidthBar key={i} p={a.p} n={a.n} w={s.w} r={unit * 4} onDown={(e) => startWidth(e, s.t, i)} />;
          })}
        </>
      )}
    </g>
  );
}

/** Same easing as the outline (regions.ts widthAt), for the hover preview. */
function widthOf(base: number, stops: WidthStop[], t: number) {
  const list = [...stops].sort((a, b) => a.t - b.t);
  if (!list.length || list[0].t > 0.005) list.unshift({ t: 0, w: base });
  if (list[list.length - 1].t < 0.995) list.push({ t: 1, w: base });
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i];
    const b = list[i + 1];
    if (t <= b.t) {
      const f = b.t - a.t > 1e-9 ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 1;
      return a.w + (b.w - a.w) * ((1 - Math.cos(Math.PI * f)) / 2);
    }
  }
  return list[list.length - 1].w;
}

/** A width point: a bar across the line as wide as the line is there, with a dot at each end to drag. */
function WidthBar({ p, n, w, r, ghost, onDown }: { p: Point; n: Point; w: number; r: number; ghost?: boolean; onDown?: (e: ReactPointerEvent) => void }) {
  const a: Point = [p[0] + (n[0] * w) / 2, p[1] + (n[1] * w) / 2];
  const b: Point = [p[0] - (n[0] * w) / 2, p[1] - (n[1] * w) / 2];
  return (
    <g className={`mvs-width-bar${ghost ? ' is-ghost' : ''}`} pointerEvents={ghost ? 'none' : undefined}>
      <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} vectorEffect="non-scaling-stroke" />
      <circle cx={a[0]} cy={a[1]} r={r} onPointerDown={onDown} />
      <circle cx={b[0]} cy={b[1]} r={r} onPointerDown={onDown} />
      <circle cx={p[0]} cy={p[1]} r={r * 0.7} className="is-mid" onPointerDown={onDown} />
    </g>
  );
}

type CutHover = { at: Point; before?: number; after?: number; pc: Piece };

/** Px with at most one decimal: 6, 2.5. */
const px = (v: number, step: number) => String(Number((v / step).toFixed(1)));

/**
 * Cut's guide, easy to read like a ruler: a red bar across the line where it will cut, and a red tag on each side
 * saying how long that side will be, in icon pixels.
 */
export function CutMark({ seg, unit, step }: { seg: CutHover; unit: number; step: number }) {
  const { pc, at } = seg;
  // Direction along the line at the cut, and across it.
  const ahead = pointOn(pc, Math.min(1, nearestOn(pc, at).t + 0.01));
  const back = pointOn(pc, Math.max(0, nearestOn(pc, at).t - 0.01));
  const len = Math.hypot(ahead[0] - back[0], ahead[1] - back[1]) || 1;
  const along: Point = [(ahead[0] - back[0]) / len, (ahead[1] - back[1]) / len];
  const across: Point = [-along[1], along[0]];
  const bar = unit * 9;
  const tag = (text: string, sign: number) => {
    // Each tag sits beside the line, a little before or after the cut.
    const off = unit * 26;
    const cx = at[0] + along[0] * off * sign + across[0] * unit * 18;
    const cy = at[1] + along[1] * off * sign + across[1] * unit * 18;
    const w = (text.length * 6.6 + 12) * unit;
    const h = unit * 18;
    return (
      <g>
        <rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={unit * 4} className="mvs-measure-pill" />
        <text x={cx} y={cy + unit * 4} fontSize={unit * 11} textAnchor="middle" className="mvs-measure-text">
          {text}
        </text>
      </g>
    );
  };
  return (
    <g className="mvs-cut-mark" pointerEvents="none">
      <line
        x1={at[0] - across[0] * bar}
        y1={at[1] - across[1] * bar}
        x2={at[0] + across[0] * bar}
        y2={at[1] + across[1] * bar}
        className="mvs-cut-bar"
        vectorEffect="non-scaling-stroke"
      />
      <circle cx={at[0]} cy={at[1]} r={unit * 3.5} className="mvs-cut-dot" vectorEffect="non-scaling-stroke" />
      {seg.before !== undefined && tag(px(seg.before, step), -1)}
      {seg.after !== undefined && tag(px(seg.after, step), 1)}
    </g>
  );
}
