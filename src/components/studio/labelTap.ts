let last = { key: '', at: 0 };

/** Whether this press on a name on the canvas is the second of a double-click (it opens for typing, like Figma's). */
export function secondTap(key: string, at: number): boolean {
  const second = last.key === key && at - last.at < 350;
  last = second ? { key: '', at: 0 } : { key, at };
  return second;
}

/** A component's name cut to its width on screen, like Figma's: a long one doesn't run over what's next to it. */
export function fitLabel(name: string, width: number): string {
  const room = Math.max(3, Math.floor(width / 6.2) - 2);
  return name.length <= room ? name : `${name.slice(0, room - 1).trimEnd()}…`;
}
