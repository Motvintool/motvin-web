import { describe, expect, it } from 'vitest';
import { parseSvg } from './svgDoc';
import {
  addMode,
  addVariable,
  bindVariable,
  boundVariable,
  detachVariable,
  duplicateVariable,
  emptyVariables,
  groupsIn,
  refreshVariables,
  removeVariables,
  resolveVariable,
  setArtboardMode,
  splitColour,
  wouldLoop,
  type Variables,
} from './variables';

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="2" y="2" width="8" height="8" fill="#ff0000"/></svg>';
const rectId = () => parseSvg(svg).shapes[0].id;

describe('colour variables', () => {
  it('makes a collection on first use, names Color, Color 2', () => {
    let m = emptyVariables();
    const a = addVariable(m, '#00000033');
    m = a.model;
    const b = addVariable(m, '#fff');
    m = b.model;
    expect(m.collections).toHaveLength(1);
    expect(m.collections[0].name).toBe('Variable collection');
    expect(m.vars.map((v) => v.name)).toEqual(['Color', 'Color 2']);
    expect(splitColour(resolveVariable(m, a.id)!)).toEqual({ hex: '#000000', alpha: 0.2 });
  });

  it('binds a fill, draws the value with its opacity, follows a change, detach keeps the colour', () => {
    const { model, id } = addVariable(emptyVariables(), '#00000033');
    let src = bindVariable(svg, [rectId()], id, 'fill', model);
    expect(src).toContain('fill="#000000"');
    expect(src).toContain('fill-opacity="0.2"');
    expect(boundVariable(parseSvg(src), [rectId()], 'fill')).toBe(id);
    const mode = model.collections[0].modes[0].id;
    const changed: Variables = { ...model, vars: model.vars.map((v) => ({ ...v, values: { [mode]: { color: '#3366ff' } } })) };
    src = refreshVariables(src, changed);
    expect(src).toContain('fill="#3366ff"');
    expect(src).not.toContain('fill-opacity');
    src = detachVariable(src, [rectId()], 'fill');
    expect(src).not.toContain('data-mvs-fill-var');
    expect(src).toContain('fill="#3366ff"');
  });

  it('modes: an artboard set to Dark draws the Dark value; aliases follow and never loop', () => {
    let m = addVariable(emptyVariables(), '#ffffff', { name: 'Base/Light' }).model;
    const col = m.collections[0].id;
    const dark = addMode(m, col);
    m = dark.model;
    const base = m.vars[0].id;
    m = { ...m, vars: m.vars.map((v) => ({ ...v, values: { ...v.values, [dark.id]: { color: '#111111' } } })) };
    const alias = addVariable(m, '#000000', { name: 'Surface' });
    m = alias.model;
    m = {
      ...m,
      vars: m.vars.map((v) => (v.id === alias.id ? { ...v, values: Object.fromEntries(Object.keys(v.values).map((k) => [k, { alias: base }])) } : v)),
    };
    expect(wouldLoop(m, base, alias.id)).toBe(true);
    let src = bindVariable(svg, [rectId()], alias.id, 'fill', m);
    expect(src).toContain('fill="#ffffff"');
    src = refreshVariables(setArtboardMode(src, col, dark.id), m);
    expect(src).toContain('fill="#111111"');
    expect(groupsIn(m, col)).toEqual(['Base']);
  });

  it('deleting a variable: aliases keep its colour, shapes keep theirs unlinked; duplicate gets a copy name', () => {
    const a = addVariable(emptyVariables(), '#123456');
    let m = a.model;
    const d = duplicateVariable(m, a.id);
    m = d.model;
    expect(m.vars[1].name).toBe('Color copy');
    const src = bindVariable(svg, [rectId()], a.id, 'fill', m);
    m = removeVariables(m, [a.id]);
    const after = refreshVariables(src, m);
    expect(after).not.toContain('data-mvs-fill-var');
    expect(after).toContain('fill="#123456"');
  });
});

describe('a colour changed by hand unlinks', () => {
  it('drops the link when the colour changes, keeps it for hide/show and for binding', async () => {
    const { addVariable, bindVariable, emptyVariables, unlinkChanged } = await import('./variables');
    const made = addVariable(emptyVariables(), '#6555dc');
    const base = '<svg viewBox="0 0 24 24"><rect x="1" y="1" width="4" height="4" fill="#000000"/></svg>';
    const bound = bindVariable(base, [1], made.id, 'fill', made.model);
    expect(unlinkChanged(base, bound)).toContain('data-mvs-fill-var');
    const red = bound.replace('fill="#6555dc"', 'fill="#ff0000"');
    expect(unlinkChanged(bound, red)).not.toContain('data-mvs-fill-var');
    const hidden = bound.replace('<rect ', '<rect fill-opacity="0" ');
    expect(unlinkChanged(bound, hidden)).toContain('data-mvs-fill-var');
    expect(unlinkChanged(hidden, bound)).toContain('data-mvs-fill-var');
  });
});

describe('deleted modes', () => {
  it('an artboard set to a deleted collection goes back to default', async () => {
    const { addVariable, emptyVariables, refreshVariables, setArtboardMode, MODES_ATTR } = await import('./variables');
    const made = addVariable(emptyVariables(), '#6555dc');
    const coll = made.model.collections[0];
    const src = setArtboardMode('<svg viewBox="0 0 24 24"><rect width="2" height="2"/></svg>', coll.id, coll.modes[0].id);
    expect(refreshVariables(src, made.model)).toContain(MODES_ATTR);
    expect(refreshVariables(src, emptyVariables())).not.toContain(MODES_ATTR);
  });
});

describe('figma variables, more', () => {
  it('number variables drive radius, stroke width and opacity; a hand change unlinks', async () => {
    const v = await import('./variables');
    let m = v.addVariable(v.emptyVariables(), 4, { name: 'Radius/md' });
    const r = m.id;
    m = v.addVariable(m.model, 50, { name: 'Opacity/half' });
    const o = m.id;
    const base = '<svg viewBox="0 0 24 24"><rect x="1" y="1" width="8" height="8" rx="1" ry="1"/></svg>';
    let s = v.bindProp(base, [1], 'rx', r, m.model);
    expect(s).toContain('rx="4"');
    expect(s).not.toContain('ry=');
    s = v.bindProp(s, [1], 'opacity', o, m.model);
    expect(s).toContain('opacity="0.5"');
    expect(v.pickable(m.model, 'radius').map((x) => x.id)).toEqual([r, o]);
    const typed = s.replace('rx="4"', 'rx="6"');
    expect(v.unlinkChanged(s, typed)).not.toContain('data-mvs-rx-var');
    expect(v.unlinkChanged(s, typed)).toContain('data-mvs-opacity-var');
  });

  it('a group mode wins over the artboard mode', async () => {
    const v = await import('./variables');
    let m = v.addVariable(v.emptyVariables(), '#ffffff', { name: 'Bg' });
    const id = m.id;
    const coll = m.model.collections[0].id;
    m = v.addMode(m.model, coll);
    const dark = m.id;
    const model = { ...m.model, vars: m.model.vars.map((x) => ({ ...x, values: { ...x.values, [dark]: { color: '#000000' } } })) };
    let s = '<svg viewBox="0 0 24 24"><g><rect width="2" height="2"/></g><rect width="3" height="3"/></svg>';
    s = v.bindProp(s, [2, 3], 'fill', id, model);
    s = v.refreshVariables(v.setNodeMode(s, 1, coll, dark), model);
    const d = parseSvg(s);
    expect(d.nodes[2].attrs.find((a) => a.name === 'fill')?.value).toBe('#000000');
    expect(d.nodes[3].attrs.find((a) => a.name === 'fill')?.value).toBe('#ffffff');
  });

  it('effect colours and gradient stops follow variables; uses, select, export, reorder, duplicate', async () => {
    const v = await import('./variables');
    const m = v.addVariable(v.emptyVariables(), '#ff000080', { name: 'Brand/Shadow' });
    let s =
      '<svg viewBox="0 0 24 24"><rect width="4" height="4" fill="url(#g1)" data-mvs-live="soft:1,2,3,#000000,0.3"/><defs><linearGradient id="g1"><stop offset="0" stop-color="#000" data-mvs-stop-color-var="' +
      m.id +
      '"/></linearGradient></defs></svg>';
    s = v.bindEffect(s, 1, 0, m.id, m.model);
    expect(s).toContain('soft:1,2,3,#ff0000,0.5');
    s = v.refreshVariables(s, m.model);
    expect(s).toContain('stop-color="#ff0000"');
    expect(s).toContain('stop-opacity="0.5"');
    expect(v.variableUses([s]).get(m.id)).toBe(2);
    expect(v.layersUsing(s, m.id)).toEqual([1]);
    expect(v.variablesCss(m.model)).toContain('--brand-shadow: #ff000080;');
    expect(JSON.parse(v.variablesJson(m.model))['Variable collection']['Mode 1'].Brand.Shadow.$value).toBe('#ff000080');
    const two = v.addVariable(m.model, '#00ff00', { name: 'Other' });
    const moved = v.moveVariables(two.model, [two.id], m.id, 'Brand');
    expect(moved.vars.map((x) => x.name)).toEqual(['Brand/Other', 'Brand/Shadow']);
    const dup = v.duplicateCollection(two.model, two.model.collections[0].id);
    expect(dup.model.collections).toHaveLength(2);
    expect(dup.model.vars).toHaveLength(4);
    expect(v.shiftFxLinks(s, 1, 0)).not.toContain('data-mvs-fx-var');
  });
});

describe('gradient next to effect filters', () => {
  it('a new gradient is not put in the made filters defs', async () => {
    const { setGradient, DEFAULT_GRADIENT } = await import('./logo');
    const src = '<svg viewBox="0 0 24 24"><rect width="4" height="4"/><defs data-mvs-made="shape-fx"><filter id="f"/></defs></svg>';
    const out = setGradient(src, [1], DEFAULT_GRADIENT);
    expect(out).toMatch(/<\/defs>\s*<defs><linearGradient/);
  });
});
