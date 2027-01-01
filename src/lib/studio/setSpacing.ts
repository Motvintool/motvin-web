import { deleteNodes } from './edit';
import { setPlaces, shiftVariants, variantCopy, type SetFrame, type SetPlace } from './setBox';
import { flow, type Shift, type Spacing } from './spacing';
import { applyEdits, attr, parseSvg } from './svgDoc';
import { SYMBOL_ATTR } from './symbols';

/**
 * Figma's smart selection on a set: the marked variants are deleted, or copied right after themselves, and all the
 * others close up or make room with the same gaps.
 */
export function reflowSet<F extends SetFrame>(frames: F[], s: SetPlace, spacing: Spacing, kind: 'delete' | 'copy', marked: string[], newId: () => string): F[] {
  const order = spacing.items.map((it) => s.mains[it.ids[0]]);
  const picked = order.filter((m) => marked.includes(m.key));
  let next = frames;
  let line = order.map((m) => m.key);
  if (kind === 'delete') {
    line = line.filter((k) => !marked.includes(k));
    next = frames.flatMap((f) => {
      const ids = picked.filter((m) => m.frame === f.id).flatMap((m) => m.ids);
      if (!ids.length) return [f];
      return f.free && ids.length === parseSvg(f.source).shapes.length ? [] : [{ ...f, source: deleteNodes(f.source, ids) }];
    });
  } else {
    const taken = s.mains.map((m) => m.values);
    for (const m of picked) {
      const f = next.find((x) => x.id === m.frame)!;
      const main = parseSvg(f.source).nodes.find((n) => attr(n, SYMBOL_ATTR) === m.key)!;
      const alone = variantCopy(`<svg>${f.source.slice(main.start, main.end)}</svg>`, m.key, taken);
      const key = attr(
        parseSvg(alone).nodes.find((n) => attr(n, SYMBOL_ATTR) !== undefined)!,
        SYMBOL_ATTR,
      )!;
      const text = alone.slice(5, -6);
      const swap = f.free && m.ids.length === parseSvg(f.source).shapes.length;
      const source = applyEdits(f.source, [{ start: swap ? main.start : main.end, end: main.end, text }]);
      next = next.flatMap((x) => (x.id !== f.id ? [x] : swap ? [x, { ...x, id: newId(), source }] : [{ ...x, source }]));
      const made = setPlaces(next).find((x) => x.key === s.key && x.home === s.home);
      taken.push(...(made?.mains.filter((x) => x.key === key).map((x) => x.values) ?? []));
      line.splice(line.indexOf(m.key) + 1, 0, key);
    }
  }
  const now = setPlaces(next).find((x) => x.key === s.key && x.home === s.home);
  if (!now) return next;
  const boxes = line.map((k) => now.mains.find((m) => m.key === k)!.flat);
  const to = flow(
    spacing,
    boxes.map((b) => [b[2] - b[0], b[3] - b[1]]),
  );
  const shifts = line.map((k, i): [string, Shift] => [
    k,
    [spacing.axis === 'y' ? 0 : to[i][0] - boxes[i][0], spacing.axis === 'x' ? 0 : to[i][1] - boxes[i][1]],
  ]);
  return shiftVariants(next, now, new Map(shifts));
}
