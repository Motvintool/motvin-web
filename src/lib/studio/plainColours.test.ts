import { describe, expect, it } from 'vitest';
import { plainColours, splitColour } from './plainColours';

describe('colours with their own see-through part', () => {
  it('reads every css form', () => {
    expect(splitColour('rgba(0,0,0,0.04)')).toEqual({ hex: '#000000', alpha: 0.04 });
    expect(splitColour('rgb(255, 0, 0)')).toEqual({ hex: '#ff0000', alpha: 1 });
    expect(splitColour('rgb(255 0 0 / 50%)')).toEqual({ hex: '#ff0000', alpha: 0.5 });
    expect(splitColour('#0000000a')).toEqual({ hex: '#000000', alpha: 10 / 255 });
    expect(splitColour('#f008')).toEqual({ hex: '#ff0000', alpha: 136 / 255 });
    expect(splitColour('hsla(0, 100%, 50%, 0.25)')).toEqual({ hex: '#ff0000', alpha: 0.25 });
    expect(splitColour('#fff')).toBeNull();
    expect(splitColour('none')).toBeNull();
    expect(splitColour('url(#g)')).toBeNull();
    expect(splitColour('currentColor')).toBeNull();
  });

  it('becomes a hex with the opacity next to it, as Figma shows a 4% black', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="8" fill="rgba(0,0,0,0.04)"/></svg>';
    expect(plainColours(svg)).toContain('fill="#000000" fill-opacity="0.04"');
  });

  it('folds into an opacity already there, and leaves plain colours alone', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10" stroke="rgba(255,0,0,0.5)" stroke-opacity="0.5" fill="#fff"/><stop stop-color="rgb(0 0 255 / 20%)"/></svg>';
    const out = plainColours(svg);
    expect(out).toContain('stroke="#ff0000" stroke-opacity="0.25"');
    expect(out).toContain('fill="#fff"');
    expect(out).toContain('stop-color="#0000ff" stop-opacity="0.2"');
  });

  it('is a no-op for a drawing without such colours', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#abc"/></svg>';
    expect(plainColours(svg)).toBe(svg);
  });
});
