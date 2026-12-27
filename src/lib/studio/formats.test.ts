import { describe, expect, it } from 'vitest';
import { toAndroidVector, toReactNative, toSvelte } from './share';

const icon =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">\n  <circle cx="12" cy="12" r="4" />\n  <path d="M4 12h2" />\n</svg>';

describe('more code formats', () => {
  it('Svelte passes props through', () => {
    expect(toSvelte(icon)).toContain('{...$$restProps}>');
  });
  it('React Native uses react-native-svg parts', () => {
    const out = toReactNative(icon, 'sun small');
    expect(out).toContain("import Svg, { Circle, Path } from 'react-native-svg';");
    expect(out).toContain('export function SunSmall(props)');
    expect(out).toContain('<Circle');
    expect(out).toContain('strokeWidth="2"');
  });
  it('Android turns every shape into a tinted path', () => {
    const out = toAndroidVector(icon);
    expect(out).toContain('android:viewportWidth="24"');
    expect(out).toContain('android:tint="?attr/colorControlNormal"');
    expect(out.match(/<path/g)?.length).toBe(2);
    expect(out).toContain('android:strokeLineCap="round"');
    expect(out).not.toContain('fillColor');
  });
});
