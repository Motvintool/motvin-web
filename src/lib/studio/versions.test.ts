import { describe, expect, it } from 'vitest';
import type { StudioFrame, StudioPage } from './files';
import { BEFORE_RESTORE, SAVED_VERSION, versionStep } from './versions';

const frames = (source: string): StudioFrame[] => [{ id: 'a', name: 'A', source, x: 0, y: 0 }];
const one = { frames: frames('<svg/>') };
const two = { frames: frames('<svg id="2"/>') };

describe('saving a version', () => {
  it('a changed drawing, or the first version, is added', () => {
    expect(versionStep(undefined, { ...one, name: SAVED_VERSION })).toBe('add');
    expect(versionStep({ ...one, name: SAVED_VERSION }, { ...two, name: SAVED_VERSION })).toBe('add');
    expect(versionStep(one, two)).toBe('add');
  });
  it('the same drawing again adds nothing', () => {
    expect(versionStep({ ...one, name: SAVED_VERSION }, { ...one, name: SAVED_VERSION })).toBe('nothing');
    expect(versionStep({ ...one, name: 'First idea' }, { ...one, name: SAVED_VERSION })).toBe('nothing');
    expect(versionStep({ ...one, name: 'First idea' }, { ...one, name: BEFORE_RESTORE })).toBe('nothing');
    expect(versionStep({ ...one, name: 'First idea' }, one)).toBe('nothing');
  });
  it('a name goes on the newest one when nobody named it, and never over a name someone gave', () => {
    expect(versionStep(one, { ...one, name: SAVED_VERSION })).toBe('name');
    expect(versionStep({ ...one, name: SAVED_VERSION }, { ...one, name: 'First idea' })).toBe('name');
    expect(versionStep({ ...one, name: 'First idea' }, { ...one, name: 'For Priya' })).toBe('add');
  });
  it('looking at another page isn’t a change; drawing on one is', () => {
    const pages = (source: string): StudioPage[] => [
      { id: 'p1', name: 'Page 1', frames: one.frames },
      { id: 'p2', name: 'Page 2', frames: frames(source) },
    ];
    expect(versionStep({ frames: one.frames, pages: pages('<b/>') }, { frames: frames('<b/>'), pages: pages('<b/>') })).toBe('nothing');
    expect(versionStep({ frames: one.frames, pages: pages('<b/>') }, { frames: one.frames, pages: pages('<c/>') })).toBe('add');
  });
});
