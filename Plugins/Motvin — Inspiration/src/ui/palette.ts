/**
 * A screen's main colours, read from its thumbnail inside the plugin (nothing is sent anywhere): the pixels are
 * grouped into similar colours, and the biggest groups that look different from each other are kept.
 */

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

/** Colours this close (in RGB) count as the same one. */
const SAME = 48;

export async function mainColors(src: string, count = 6): Promise<string[]> {
  const image = new Image();
  image.src = src;
  await image.decode();
  const width = 64;
  const height = Math.max(1, Math.round((image.naturalHeight / image.naturalWidth) * width));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);

  // Group by 4 bits a channel; each group keeps its pixel count and colour sum.
  const groups = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const group = groups.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    group.n += 1;
    group.r += r;
    group.g += g;
    group.b += b;
    groups.set(key, group);
  }
  const ranked = [...groups.values()].map((g) => ({ n: g.n, r: g.r / g.n, g: g.g / g.n, b: g.b / g.n })).sort((a, b) => b.n - a.n);

  const kept: { r: number; g: number; b: number }[] = [];
  for (const colour of ranked) {
    if (kept.length >= count) break;
    if (kept.every((k) => Math.hypot(k.r - colour.r, k.g - colour.g, k.b - colour.b) > SAME)) kept.push(colour);
  }
  return kept.map((k) => hex(k.r, k.g, k.b));
}

/** Copies text; the plugin's frame may block the clipboard API, so a hidden text box is the fallback. */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    const box = document.createElement('textarea');
    box.value = text;
    box.style.position = 'fixed';
    box.style.opacity = '0';
    document.body.appendChild(box);
    box.select();
    document.execCommand('copy');
    box.remove();
  }
}
