/**
 * Figma's batch rename: each new name from "Rename to" ($& is the current name, $n counts up from `start`, $N counts
 * down to it, more letters pad it with zeros: $nn is 01) and "Match" → "Replace with" on the current names. Names come in layer order (top first). `regex`: Match is a pattern, and $1 in Replace is its first group.
 */
export type BatchRename = { to: string; match: string; replace: string; start: number; regex?: boolean };

export function batchNames(names: string[], r: BatchRename): string[] {
  const count = names.length;
  let pattern: RegExp | null = null;
  try {
    if (r.regex && r.match) pattern = new RegExp(r.match, 'gu');
  } catch {
    // Not a pattern yet (still being typed): the names stay.
  }
  return names.map((name, i) => {
    const replaced = !r.match ? name : pattern ? name.replace(pattern, r.replace) : r.regex ? name : name.split(r.match).join(r.replace);
    if (!r.to) return replaced;
    return r.to.replace(/\$(&|n+|N+)/g, (_m, c: string) =>
      c === '&' ? replaced : String(c[0] === 'n' ? r.start + i : r.start + count - 1 - i).padStart(c.length, '0'),
    );
  });
}
