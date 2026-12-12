import { describe, expect, it } from 'vitest';
import { findByName, nearName, says } from './fuzzy';

const apps = ['Uxcel', 'Duolingo', 'ChatGPT', 'Forest', 'Notion', 'LINE', 'Ramp'];

describe('search names', () => {
  it('ignores spaces and dashes', () => {
    expect(says('ChatGPT', 'chat gpt')).toBe(true);
    expect(says('Sign up', 'signup')).toBe(true);
    expect(says('Signup forms', 'sign up')).toBe(true);
  });

  it('finds an app with a small typo', () => {
    expect(findByName(apps, 'uxcl', (a) => a)).toEqual(['Uxcel']);
    expect(findByName(apps, 'duolngo', (a) => a)).toEqual(['Duolingo']);
    expect(findByName(apps, 'chatgtp', (a) => a)).toEqual(['ChatGPT']);
  });

  it('prefers what matches as typed, and forgives nothing in short words', () => {
    expect(findByName(apps, 'line', (a) => a)).toEqual(['LINE']);
    expect(nearName('Ramp', 'rmp')).toBe(false);
    expect(findByName(apps, 'zzqqxx', (a) => a)).toEqual([]);
  });
});
