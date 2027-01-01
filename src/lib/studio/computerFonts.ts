/**
 * The fonts installed on this computer, like Figma's list. Chrome and Edge hand them over once the person allows it
 * (asked on a click, remembered after that); other browsers can't, and use font files instead. Nothing is copied: a
 * font is read from the computer when words are drawn with it, and a Studio file only keeps the font's name.
 */

export type ComputerFont = { name: string; family: string; style: string };
/** `none`: this browser can't; `ask`: it can, once allowed; `blocked`: the person said no. */
export type FontAccess = 'none' | 'ask' | 'yes' | 'blocked';

type FontData = { postscriptName: string; fullName: string; family: string; style: string; blob(): Promise<Blob> };
type WithFonts = { queryLocalFonts?: () => Promise<FontData[]> };

const reader = () => (typeof window === 'undefined' ? undefined : (window as unknown as WithFonts).queryLocalFonts?.bind(window));

export async function fontAccess(): Promise<FontAccess> {
  if (!reader()) return 'none';
  try {
    const { state } = await navigator.permissions.query({ name: 'local-fonts' as PermissionName });
    return state === 'granted' ? 'yes' : state === 'denied' ? 'blocked' : 'ask';
  } catch {
    return 'ask';
  }
}

/** Names compare by their letters: "Poppins-Bold" is "Poppins Bold". */
export const plainName = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

let list: Map<string, FontData> | null = null;
let reading: Promise<Map<string, FontData>> | null = null;

async function read(): Promise<Map<string, FontData>> {
  const out = new Map<string, FontData>();
  // (Names that start with a dot are the system's own, not for use.)
  for (const f of await reader()!()) if (f.fullName && !f.fullName.startsWith('.') && !out.has(plainName(f.fullName))) out.set(plainName(f.fullName), f);
  return (list = out);
}

/** On a click: asks to use this computer's fonts (or reads them again, for one just installed). */
export async function askForFonts(): Promise<FontAccess> {
  if (!reader()) return 'none';
  try {
    await (reading = read());
  } catch {
    // (Said no, or closed the question.)
  }
  reading = null;
  return fontAccess();
}

/** Reads this computer's fonts again, where that's allowed (never asks): true when one was installed or removed since. */
export async function fontsChanged(): Promise<boolean> {
  if ((await fontAccess()) !== 'yes') return false;
  const names = (m: Map<string, FontData> | null) => [...(m?.keys() ?? [])].sort().join();
  const was = names(list);
  await (reading ??= read().finally(() => (reading = null))).catch(() => null);
  return names(list) !== was;
}

/** This computer's fonts, if that's allowed. Never asks. */
async function fonts(): Promise<Map<string, FontData>> {
  if (list) return list;
  if ((await fontAccess()) !== 'yes') return new Map();
  reading ??= read().finally(() => (reading = null));
  return reading.catch(() => new Map<string, FontData>());
}

export const computerFonts = async (): Promise<ComputerFont[]> =>
  [...(await fonts()).values()].map((f) => ({ name: f.fullName, family: f.family || f.fullName, style: f.style || 'Regular' }));

export async function computerFont(name: string): Promise<{ data: ArrayBuffer; font: ComputerFont } | null> {
  const f = (await fonts()).get(plainName(name));
  if (!f) return null;
  const data = await (await f.blob()).arrayBuffer();
  return { data: oneFont(data, f.postscriptName), font: { name: f.fullName, family: f.family, style: f.style } };
}

/** A collection (.ttc: several fonts in one file, as Windows keeps some) cut down to the font asked for. */
export function oneFont(file: ArrayBuffer, postscriptName: string): ArrayBuffer {
  const v = new DataView(file);
  if (file.byteLength < 16 || v.getUint32(0) !== 0x74746366) return file;
  const starts = Array.from({ length: v.getUint32(8) }, (_x, i) => v.getUint32(12 + i * 4));
  const at = starts.find((s) => postscriptOf(v, s) === postscriptName) ?? starts[0];
  const n = v.getUint16(at + 4);
  const head = 12 + n * 16;
  const parts = Array.from({ length: n }, (_x, i) => ({ dir: at + 12 + i * 16, from: v.getUint32(at + 20 + i * 16), size: v.getUint32(at + 24 + i * 16) }));
  const out = new Uint8Array(parts.reduce((sum, p) => sum + ((p.size + 3) & ~3), head));
  out.set(new Uint8Array(file, at, head));
  const dv = new DataView(out.buffer);
  let to = head;
  parts.forEach((p, i) => {
    out.set(new Uint8Array(file, p.from, p.size), to);
    dv.setUint32(12 + i * 16 + 8, to);
    to += (p.size + 3) & ~3;
  });
  return out.buffer;
}

/** The PostScript name (name 6) of the font whose table list starts at `start`. */
function postscriptOf(v: DataView, start: number): string | null {
  for (let i = 0; i < v.getUint16(start + 4); i++) {
    const dir = start + 12 + i * 16;
    if (v.getUint32(dir) !== 0x6e616d65) continue;
    const name = v.getUint32(dir + 8);
    const text = name + v.getUint16(name + 4);
    for (let k = 0; k < v.getUint16(name + 2); k++) {
      const r = name + 6 + k * 12;
      if (v.getUint16(r + 6) !== 6) continue;
      const bytes = new Uint8Array(v.buffer, text + v.getUint16(r + 10), v.getUint16(r + 8));
      return String.fromCharCode(...bytes.filter((b) => b));
    }
  }
  return null;
}
