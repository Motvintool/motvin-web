import { expect, it } from 'vitest';
import { memoryWatch } from './tabMemory';

it('warns at 90% twice in a row, and stays until there is clearly room again', () => {
  const at = memoryWatch();
  expect([0.5, 0.95, 0.6, 0.9, 0.92, 0.88, 0.86, 0.84, 0.91].map(at)).toEqual([false, false, false, false, true, true, true, false, false]);
});
