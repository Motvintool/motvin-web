import { expect, test } from 'vitest';
import { nameLayers } from './svgDoc';

const main = (key: string, inner: string) => `<g data-mvs-symbol="${key}" data-name="${key}">${inner}</g>`;
const rect = (name: string) => `<rect width="4" height="4" data-name="${name}"/>`;
const svg = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${inner}</svg>`;

test('a copied component keeps its layers’ names, so changes carry between variants', () => {
  const src = svg(main('a', rect('Rectangle 2')) + main('b', rect('Rectangle 2')));
  expect(nameLayers(src)).toBe(src);
  // The same out on the canvas, where the first one is another free layer.
  const alone = svg(main('b', rect('Rectangle 2')));
  expect(nameLayers(alone, ['Rectangle 2'])).toBe(alone);
});

test('a copy inside one component, or outside any, still gets the next number', () => {
  expect(nameLayers(svg(main('a', rect('Rectangle 2') + rect('Rectangle 2'))))).toContain('data-name="Rectangle 3"');
  expect(nameLayers(svg(main('a', rect('Rectangle 2')) + rect('Rectangle 2')))).toContain('data-name="Rectangle 3"');
});
