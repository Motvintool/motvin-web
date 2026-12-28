/**
 * Finds the dot under the pointer among many (a traced logo's 12,000 points), like Figma's own picking: the dots
 * aren't page elements, so the browser can't tell which one was hit. A grid of cells keeps each look-up to the few
 * dots near the pointer, however many there are.
 */
export class PointIndex<T> {
  private cells = new Map<string, number[]>();
  private xs: number[] = [];
  private ys: number[] = [];
  private rs: number[] = [];
  private items: T[] = [];

  constructor(private cell: number) {
    if (!(cell > 0)) this.cell = 1;
  }

  get size() {
    return this.items.length;
  }

  /** Adds a dot at (x, y) with radius r; items added later are on top. */
  add(x: number, y: number, r: number, item: T) {
    const i = this.items.length;
    this.xs.push(x);
    this.ys.push(y);
    this.rs.push(r);
    this.items.push(item);
    this.maxR = -1;
    const key = this.key(Math.floor(x / this.cell), Math.floor(y / this.cell));
    const list = this.cells.get(key);
    if (list) list.push(i);
    else this.cells.set(key, [i]);
  }

  /**
   * The dot nearest (x, y) within `reach` of its edge (its radius plus reach), or null. Of dots equally near, the one
   * on top wins.
   */
  nearest(x: number, y: number, reach: number): T | null {
    let best = -1;
    let bestD = Infinity;
    const maxR = reach + this.maxRadius();
    const c0 = Math.floor((x - maxR) / this.cell);
    const c1 = Math.floor((x + maxR) / this.cell);
    const r0 = Math.floor((y - maxR) / this.cell);
    const r1 = Math.floor((y + maxR) / this.cell);
    for (let cx = c0; cx <= c1; cx++) {
      for (let cy = r0; cy <= r1; cy++) {
        const list = this.cells.get(this.key(cx, cy));
        if (!list) continue;
        for (const i of list) {
          const d = Math.hypot(this.xs[i] - x, this.ys[i] - y);
          if (d > this.rs[i] + reach) continue;
          if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && i > best)) [best, bestD] = [i, d];
        }
      }
    }
    return best < 0 ? null : this.items[best];
  }

  private maxR = -1;
  private maxRadius() {
    if (this.maxR < 0) this.maxR = this.rs.reduce((a, b) => Math.max(a, b), 0);
    return this.maxR;
  }

  private key(cx: number, cy: number) {
    return `${cx},${cy}`;
  }
}
