import { selectionBounds, shapesWithin } from './edit';
import type { ColourStyle, EffectStyle, TextStyle } from './styles';
import { attr, parseSvg } from './svgDoc';
import { mastersOf, type Masters } from './symbols';
import { resolveValue, type Variables, type VarValue } from './variables';
import { setsOf } from './variants';

/**
 * Libraries, like Figma's: a file publishes its styles, variables, components and brushes; other files of the same
 * account add it and use them. A file keeps its own copy of what was published, so nothing changes in it until its
 * owner takes the update. What came from a library is marked with it (`lib`) and changes only through it.
 */
export type LibRef = { id: string; name: string };
/** A brush made from a layer. `art`: see strokeStyle's own brushes. */
export type OwnBrush = { id: string; name: string; kind: 'stretch' | 'scatter'; art: string; lib?: LibRef };
export type LibComponent = {
  key: string;
  name: string;
  inner: string;
  defs?: [string, string][];
  look?: [string, string][];
  box?: [number, number, number, number];
  /** What it's for, in words. */
  desc?: string;
};
export type FileStyles = { colour: ColourStyle[]; text: TextStyle[]; effect: EffectStyle[] };
export type Library = {
  id: string;
  name: string;
  /** When it was published. */
  at: number;
  styles: FileStyles;
  variables: Variables;
  components: LibComponent[];
  brushes: OwnBrush[];
};
/** A published file in the list: what it holds, without the things themselves. */
export type LibraryInfo = LibRef & { at: number; styles: number; variables: number; components: number; brushes: number };

export const localOnly = <T extends { lib?: LibRef }>(list: T[]): T[] => list.filter((x) => !x.lib);
export const libraryInfo = (l: Library): LibraryInfo => ({
  id: l.id,
  name: l.name,
  at: l.at,
  styles: l.styles.colour.length + l.styles.text.length + l.styles.effect.length,
  variables: l.variables.vars.length,
  components: l.components.length,
  brushes: l.brushes.length,
});

/** The file's own variables: not the ones its libraries brought. */
export function localVariables(model: Variables): Variables {
  if (!model.collections.some((c) => c.lib)) return model;
  const collections = localOnly(model.collections);
  const own = new Set(collections.map((c) => c.id));
  return { collections, vars: model.vars.filter((v) => own.has(v.collection)) };
}

const asValue = (v: string | number | boolean | null): VarValue | null =>
  v === null ? null : typeof v === 'number' ? { number: v } : typeof v === 'boolean' ? { boolean: v } : { color: v };

/** What a file publishes: its own things only, whole on their own (a variable that follows one left out keeps its value). */
export function makeLibrary(ref: LibRef, from: { styles: FileStyles; variables: Variables; brushes: OwnBrush[]; sources: string[] }): Library {
  const own = localVariables(from.variables);
  const vars = own.vars.filter((v) => !v.hidden);
  const out = new Set(vars.map((v) => v.id));
  const used = new Set(vars.map((v) => v.collection));
  const components: LibComponent[] = [];
  const seen = new Set<string>();
  const values = new Map([...setsOf(from.sources).values()].flatMap((s) => s.variants.map((v) => [v.key, Object.values(v.values).join(', ')] as const)));
  for (const source of from.sources) {
    const masters = mastersOf(source);
    if (!masters.size) continue;
    const doc = parseSvg(source);
    for (const [key, m] of masters) {
      if (seen.has(key)) continue;
      seen.add(key);
      const n = doc.nodes.find((x) => attr(x, 'data-mvs-symbol') === key);
      const box = n ? selectionBounds(doc, shapesWithin(doc, n)) : null;
      const variant = values.get(key);
      components.push({
        key,
        name: variant ? `${m.name} (${variant})` : m.name,
        inner: m.inner,
        ...(m.defs?.size ? { defs: [...m.defs] } : {}),
        ...(m.look ? { look: m.look } : {}),
        ...(m.desc ? { desc: m.desc } : {}),
        ...(box ? { box: [box[0], box[1], box[2], box[3]] as LibComponent['box'] } : {}),
      });
    }
  }
  return {
    ...ref,
    at: Date.now(),
    styles: { colour: localOnly(from.styles.colour), text: localOnly(from.styles.text), effect: localOnly(from.styles.effect) },
    variables: {
      collections: own.collections.filter((c) => used.has(c.id)),
      vars: vars.map((v) => ({
        ...v,
        values: Object.fromEntries(
          Object.entries(v.values).map(([mode, value]) => {
            if (!('alias' in value) || out.has(value.alias)) return [mode, value];
            const plain = resolveValue(from.variables, value.alias);
            // (A text's plain value is a string, not a colour.)
            return [mode, v.type === 'string' ? { string: String(plain ?? '') } : (asValue(plain) ?? value)];
          }),
        ),
      })),
    },
    components,
    brushes: localOnly(from.brushes),
  };
}

/** Whether two publishings hold the same things (whenever they were made, whatever the file is called now). */
export const sameLibrary = (a: Library | null | undefined, b: Library | null | undefined) => {
  const text = (l: Library | null | undefined) => (l ? JSON.stringify([l.styles, l.variables, l.components, l.brushes]) : '');
  return text(a) === text(b);
};
export const emptyLibrary = (l: Library) => {
  const i = libraryInfo(l);
  return !(i.styles + i.variables + i.components + i.brushes);
};

/** The file's own list with what its libraries hold after it. (Its own wins where both have one: a copy of a file.) */
function join<T extends { id: string; lib?: LibRef }>(list: T[], libs: Library[], of: (l: Library) => T[]): T[] {
  const own = localOnly(list);
  const taken = new Set(own.map((x) => x.id));
  const more = libs.flatMap((l) =>
    of(l).flatMap((x) => {
      if (taken.has(x.id)) return [];
      taken.add(x.id);
      return [{ ...x, lib: { id: l.id, name: l.name } }];
    }),
  );
  return more.length || own.length !== list.length ? [...own, ...more] : list;
}
export const joinStyles = (s: FileStyles, libs: Library[]): FileStyles => ({
  colour: join(s.colour, libs, (l) => l.styles.colour),
  text: join(s.text, libs, (l) => l.styles.text),
  effect: join(s.effect, libs, (l) => l.styles.effect),
});
export const joinBrushes = (list: OwnBrush[], libs: Library[]) => join(list, libs, (l) => l.brushes);
export function joinVariables(model: Variables, libs: Library[]): Variables {
  const own = localVariables(model);
  const collections = join(own.collections, libs, (l) => l.variables.collections);
  if (collections.length === own.collections.length) return own;
  const from = new Map(collections.filter((c) => c.lib).map((c) => [c.id, c.lib!.id]));
  const taken = new Set(own.vars.map((v) => v.id));
  return { collections, vars: [...own.vars, ...libs.flatMap((l) => l.variables.vars.filter((v) => from.get(v.collection) === l.id && !taken.has(v.id)))] };
}

/** The libraries' components, for instances to draw from. */
export function libraryMasters(libs: Library[], into: Masters = new Map()): Masters {
  for (const l of libs)
    for (const c of l.components)
      if (!into.has(c.key)) into.set(c.key, { inner: c.inner, name: c.name, defs: c.defs && new Map(c.defs), look: c.look, desc: c.desc });
  return into;
}
