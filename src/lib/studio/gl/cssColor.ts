/**
 * CSS colours (hex, rgb(), hsl(), named, color-mix…) as 0–1 RGBA (straight, not premultiplied), read once each
 * through a small CPU canvas: the browser's own reading, so the graphics card paints exactly the SVG's colours.
 */
const seen = new Map<string, [number, number, number, number] | null>();
let ctx: CanvasRenderingContext2D | null = null;

export function cssColor(css: string): [number, number, number, number] | null {
  const key = css.trim();
  if (!key) return null;
  const known = seen.get(key);
  if (known !== undefined) return known;
  if (key === 'transparent') return [0, 0, 0, 0];
  ctx ??= typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  // Two readings from different starting colours: a colour the browser can't read leaves them different.
  const read = (start: string) => {
    ctx!.clearRect(0, 0, 1, 1);
    ctx!.fillStyle = start;
    ctx!.fillStyle = key;
    ctx!.fillRect(0, 0, 1, 1);
    return ctx!.getImageData(0, 0, 1, 1).data;
  };
  const a = read('#000');
  const b = read('#fff');
  let out: [number, number, number, number] | null = null;
  if (a.every((v, i) => v === b[i])) {
    const al = a[3] / 255;
    // getImageData gives un-premultiplied colour; a fully see-through one is just transparent.
    out = al ? [a[0] / 255, a[1] / 255, a[2] / 255, al] : [0, 0, 0, 0];
  }
  if (seen.size > 5000) seen.clear();
  seen.set(key, out);
  return out;
}
