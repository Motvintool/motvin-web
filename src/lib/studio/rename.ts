/**
 * Figma's batch rename: each new name from "Rename to" ($& is the current name, $n counts up from `start`, $N counts
 * down to it) and "Match" → "Replace with" on the current names. Names come in layer order (top first).
 */
export type BatchRename = { to: string; match: string; replace: string; start: number };

export function batchNames(names: string[], r: BatchRename): string[] {
  const count = names.length;
  return names.map((name, i) => {
    const replaced = r.match ? name.split(r.match).join(r.replace) : name;
    if (!r.to) return replaced;
    return r.to.replace(/\$(&|n|N)/g, (_m, c: string) => (c === '&' ? replaced : String(c === 'n' ? r.start + i : r.start + count - 1 - i)));
  });
}
