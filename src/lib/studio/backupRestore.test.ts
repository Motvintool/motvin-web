import { describe, expect, it } from 'vitest';
import { fileFromBackup, type StudioFile } from './files';

const full: Omit<StudioFile, 'owner'> = {
  id: 'f1',
  tool: 'logo',
  name: 'Brand',
  source: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"/>',
  frames: [{ id: 'a', name: 'Mark', source: '<svg/>', x: 0, y: 0 }],
  pages: [
    { id: 'p1', name: 'Page 1', frames: [] },
    { id: 'p2', name: 'Page 2', frames: [], bg: '#fff' },
  ],
  pageId: 'p2',
  swatches: ['#ff0000', '#00ff00'],
  colourStyles: [{ id: 'c1', name: 'Brand red', colour: '#ff0000' }] as unknown as StudioFile['colourStyles'],
  textStyles: [{ id: 't1', name: 'Title' }] as unknown as StudioFile['textStyles'],
  effectStyles: [{ id: 'e1', name: 'Shadow' }] as unknown as StudioFile['effectStyles'],
  variables: { collections: [] } as unknown as StudioFile['variables'],
  reference: { src: 'data:image/png;base64,AA', x: 0, y: 0, w: 10, h: 10 } as unknown as StudioFile['reference'],
  favourite: true,
  projectId: 'proj',
  createdAt: 1000,
  updatedAt: 2000,
  trashedAt: null,
};

describe('backup restore', () => {
  it('brings a file back exactly as it was backed up', () => {
    const { owner, ...rest } = fileFromBackup(JSON.parse(JSON.stringify(full)), 'me');
    expect(owner).toBe('me');
    expect(rest).toEqual(full);
  });

  it('keeps old backups working and drops fields of the wrong shape', () => {
    const old = { id: 'f2', name: 'Old', source: '<svg/>', projectId: null, createdAt: 5, updatedAt: 6, trashedAt: null } as unknown as Omit<
      StudioFile,
      'owner'
    >;
    const back = fileFromBackup(old, 'me');
    expect(back.tool).toBe('icon');
    expect(back.favourite).toBeUndefined();
    expect(back.pages).toBeUndefined();

    const bad = { ...old, tool: 'banana', pages: 'nope', variables: [1], reference: 'x', swatches: [1, '#000'], favourite: 'yes' } as unknown as Omit<
      StudioFile,
      'owner'
    >;
    const fixed = fileFromBackup(bad, 'me');
    expect(fixed.tool).toBe('icon');
    expect(fixed.pages).toBeUndefined();
    expect(fixed.variables).toBeUndefined();
    expect(fixed.reference).toBeUndefined();
    expect(fixed.swatches).toEqual(['#000']);
    expect(fixed.favourite).toBeUndefined();
  });
});

describe('new logo files', () => {
  it('start with thin lines (4 px on a 512 canvas)', async () => {
    const { blankLogo } = await import('./files');
    expect(blankLogo()).toMatch(/stroke-width="4"/);
  });
});
