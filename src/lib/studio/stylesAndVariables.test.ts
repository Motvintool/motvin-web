import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyColourStyle,
  applyEffectStyle,
  relinkColour,
  restyleGradient,
  STYLE_ATTR,
  textStyleOf,
  TEXT_STYLE_ATTR,
  unlinkChangedStyles,
  withTextStyle,
  type ColourStyle,
} from './styles';
import { attr, parseSvg } from './svgDoc';
import { addText, DEFAULT_TEXT, loadFont, setText, textOf, type LogoText } from './text';
import {
  addMode,
  addVariable,
  bindProp,
  boundVariable,
  emptyVariables,
  pickable,
  refreshVariables,
  resolveValue,
  setArtboardMode,
  unlinkChanged,
} from './variables';
import { setAttrsOn } from './edit';

const read = async (file: string) => {
  const buf = await readFile(path.join(process.cwd(), 'public', file));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
};
const box = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="10" y="10" width="20" height="20" fill="#111111" /></svg>';
const rect = (s: string) => parseSvg(s).nodes.find((n) => n.tag === 'rect')!;
const t: LogoText = { ...DEFAULT_TEXT, font: 'zt-nature', text: 'Motvin', size: 32 };
const withWords = async () => {
  const made = addText('<svg viewBox="0 0 512 512"></svg>', await loadFont('zt-nature', read), t, [10, 10]);
  const src = typeof made === 'string' ? made : made.source;
  return { src, id: parseSvg(src).nodes.find((n) => textOf(n))!.id };
};

describe('styles, like Figma’s', () => {
  const grad: ColourStyle = {
    id: 'g1',
    name: 'Sky',
    color: '#0000ff',
    gradient: {
      kind: 'linear',
      angle: 90,
      stops: [
        { offset: 0, color: '#0000ff' },
        { offset: 1, color: '#ffffff' },
      ],
    },
  };

  it('a gradient style is applied, redrawn, and swapped for a plain colour', () => {
    const on = applyColourStyle(box, [rect(box).id], grad, 'fill');
    expect(attr(rect(on), 'fill')).toMatch(/^url\(#/);
    expect(attr(rect(on), STYLE_ATTR.fill)).toBe('g1');
    const redrawn = restyleGradient(on, { ...grad, gradient: { ...grad.gradient!, stops: [{ offset: 0, color: '#ff0000' }, grad.gradient!.stops[1]] } });
    expect(redrawn).toContain('#ff0000');
    const plain = relinkColour(redrawn, { id: 'g1', name: 'Sky', color: '#00ff00' });
    expect(attr(rect(plain), 'fill')).toBe('#00ff00');
    expect(attr(rect(plain), STYLE_ATTR.fill)).toBe('g1');
  });

  it('a colour changed by hand unlinks the layer; moving or hiding it keeps the link', () => {
    const on = applyColourStyle(box, [rect(box).id], { id: 'c1', name: 'Ink', color: '#222222' }, 'fill');
    const id = rect(on).id;
    expect(attr(rect(unlinkChangedStyles(on, setAttrsOn(on, [id], { fill: '#ff0000' }))), STYLE_ATTR.fill)).toBeUndefined();
    expect(attr(rect(unlinkChangedStyles(on, setAttrsOn(on, [id], { x: '40' }))), STYLE_ATTR.fill)).toBe('c1');
    expect(attr(rect(unlinkChangedStyles(on, setAttrsOn(on, [id], { 'fill-opacity': '0' }))), STYLE_ATTR.fill)).toBe('c1');
  });

  it('an effect style links the layer until its effects change', () => {
    const fx = { id: 'e1', name: 'Lift', effects: [{ kind: 'soft' as const, dx: 0, dy: 4, r: 2, color: '#000000', opacity: 0.25 }] };
    const on = applyEffectStyle(box, [rect(box).id], fx);
    expect(on).toContain('data-mvs-effect-style="e1"');
    const owner = parseSvg(on).nodes.find((n) => attr(n, 'data-mvs-effect-style'))!;
    const softer = applyEffectStyle(on, [rect(on).id], { ...fx, effects: [{ ...fx.effects[0], r: 9 }] });
    expect(unlinkChangedStyles(on, softer)).not.toContain('data-mvs-effect-style');
    expect(unlinkChangedStyles(on, setAttrsOn(on, [owner.id], { opacity: '0.5' }))).toContain('data-mvs-effect-style="e1"');
  });

  it('a text style keeps the type settings, not the words or the alignment; new words keep the link', async () => {
    const style = { id: 't1', name: 'Big', ...textStyleOf({ ...t, size: 60, decoration: 'underline', align: 'right' }) };
    expect(style).not.toHaveProperty('text');
    expect(style).not.toHaveProperty('align');
    const { src, id } = await withWords();
    const font = await loadFont('zt-nature', read);
    const on = setAttrsOn(setText(src, id, font, withTextStyle(t, style)), [id], { [TEXT_STYLE_ATTR]: 't1' });
    const now = textOf(parseSvg(on).nodes[id])!;
    expect([now.text, now.size, now.decoration, now.align]).toEqual(['Motvin', 60, 'underline', 'left']);
    expect(unlinkChangedStyles(on, setText(on, id, font, { ...now, text: 'Hello' }))).toContain(`${TEXT_STYLE_ATTR}="t1"`);
    expect(unlinkChangedStyles(on, setText(on, id, font, { ...now, size: 20 }))).not.toContain(`${TEXT_STYLE_ATTR}="t1"`);
  });
});

describe('number, string and boolean variables, like Figma’s', () => {
  it('each keeps its type, a value per mode, and is offered where it fits', () => {
    let m = emptyVariables();
    const n = addVariable(m, 48);
    const s = addVariable(n.model, 'Welcome', { type: 'string' });
    const b = addVariable(s.model, true);
    m = b.model;
    expect(m.vars.map((v) => v.name)).toEqual(['Number', 'String', 'Boolean']);
    expect([n.id, s.id, b.id].map((id) => resolveValue(m, id))).toEqual([48, 'Welcome', true]);
    expect(pickable(m, 'size').map((v) => v.id)).toEqual([n.id]);
    // (A number can be a text's words too.)
    expect(pickable(m, 'content').map((v) => v.id)).toEqual([n.id, s.id]);
    expect(pickable(m, 'visible').map((v) => v.id)).toEqual([b.id]);
  });

  it('a width and visibility follow their variables through modes; a width set by hand lets go', () => {
    const n = addVariable(emptyVariables(), 48);
    const b = addVariable(n.model, true);
    const two = addMode(b.model, b.model.collections[0].id);
    const m = {
      ...two.model,
      vars: two.model.vars.map((v) => ({ ...v, values: { ...v.values, [two.id]: v.id === n.id ? { number: 60 } : { boolean: false } } })),
    };
    let src = bindProp(bindProp(box, [rect(box).id], 'width', n.id, m), [rect(box).id], 'visible', b.id, m);
    expect([attr(rect(src), 'width'), attr(rect(src), 'visibility')]).toEqual(['48', undefined]);
    src = refreshVariables(setArtboardMode(src, m.collections[0].id, two.id), m);
    expect([attr(rect(src), 'width'), attr(rect(src), 'visibility')]).toEqual(['60', 'hidden']);
    const hand = unlinkChanged(src, setAttrsOn(src, [rect(src).id], { width: '33' }));
    expect(boundVariable(parseSvg(hand), [rect(hand).id], 'width')).toBeNull();
    expect(boundVariable(parseSvg(hand), [rect(hand).id], 'visible')).toBe(b.id);
  });

  it('a text’s words and size follow variables', async () => {
    const { src, id } = await withWords();
    const n = addVariable(emptyVariables(), 48);
    const s = addVariable(n.model, 'Welcome', { type: 'string' });
    const out = refreshVariables(bindProp(bindProp(src, [id], 'text-content', s.id, s.model), [id], 'font-size', n.id, s.model), s.model);
    const now = textOf(parseSvg(out).nodes[id])!;
    expect([now.text, now.size]).toEqual(['Welcome', 48]);
  });
});
