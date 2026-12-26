'use client';

import { useEffect, useRef, useState } from 'react';

type Group = { title: string; keys: [string, string][] };

/** Every shortcut the editor answers to, grouped like Figma's Keyboard shortcuts panel. `logo` swaps the logo-only ones. */
function groups(mod: string, logo: boolean): Group[] {
  return [
    {
      title: 'Tools',
      keys: [
        ['Move', 'V'],
        ['Scale', logo ? 'S' : 'K'],
        ['Hand', 'H  ·  Space'],
        ['Artboard', 'F'],
        ['Rectangle', 'R'],
        ['Ellipse', 'O'],
        ['Line', 'L'],
        ['Arrow', '⇧L'],
        ['Pen', 'P'],
        ['Colour picker', 'I'],
        ...(logo
          ? ([
              ['Text', 'T'],
              ['Pencil', 'N'],
              ['Brush', 'B'],
              ['Blob brush', '⇧B'],
              ['Knife', 'K'],
            ] as [string, string][])
          : []),
      ],
    },
    {
      title: 'Edit',
      keys: [
        ['Undo', `${mod}Z`],
        ['Redo', `⇧${mod}Z`],
        ['Copy', `${mod}C`],
        ['Cut', `${mod}X`],
        ['Paste', `${mod}V`],
        ['Paste over selection', `⇧${mod}V`],
        ['Paste to replace', `⇧${mod}R`],
        ...(logo
          ? ([
              ['Paste in front', `${mod}F`],
              ['Paste in back', `${mod}B`],
            ] as [string, string][])
          : []),
        ['Duplicate', `${mod}D`],
        ['Copy as PNG', `⇧${mod}C`],
        ['Copy properties', `⌥${mod}C`],
        ['Paste properties', `⌥${mod}V`],
        ['Place image', `⇧${mod}K`],
        ['Export', `⇧${mod}E`],
        ['Save to version history', `⌥${mod}S`],
        ['Delete', '⌫'],
      ],
    },
    {
      title: 'Selection',
      keys: [
        ['Select all', `${mod}A`],
        ['Select inverse', `⇧${mod}A`],
        ['Select inside / deeper', 'Double-click  ·  ↵'],
        ['Select parent', 'Esc  ·  ⇧↵'],
        ['Next / previous layer', 'Tab  ·  ⇧Tab'],
        ['Pick inside groups', `${mod} click`],
        ['Rename', `${mod}R`],
        ['Hide / show', `⇧${mod}H`],
        ['Lock / unlock', `⇧${mod}L`],
        ['Collapse layers', '⌥L'],
      ],
    },
    {
      title: 'Shape',
      keys: [
        ['Group', `${mod}G`],
        ['Ungroup', `⇧${mod}G`],
        ['Frame selection', `⌥${mod}G`],
        ['Flatten', `${mod}E`],
        ['Outline stroke', `⌥${mod}O`],
        ['Use as mask', mod === '⌘' ? '⌃⌘M' : 'Ctrl+Alt+M'],
        ['Union', '⌥⇧U'],
        ['Subtract', '⌥⇧S'],
        ['Intersect', '⌥⇧I'],
        ['Exclude', '⌥⇧E'],
        ['Split', 'X'],
        ['Join', 'J'],
        ['Flip horizontal', '⇧H'],
        ['Flip vertical', '⇧V'],
        ['Create component', `⌥${mod}K`],
        ['Detach instance', `⌥${mod}B`],
      ],
    },
    {
      title: 'Arrange',
      keys: [
        ['Bring forward', `${mod}]`],
        ['Send backward', `${mod}[`],
        ['Bring to front', `⌥${mod}]`],
        ['Send to back', `⌥${mod}[`],
        ['Align left / centre / right', '⌥A  ·  ⌥H  ·  ⌥D'],
        ['Align top / middle / bottom', '⌥W  ·  ⌥V  ·  ⌥S'],
        ['Distribute', '⌃⌥H  ·  ⌃⌥V'],
        ['Nudge', '←↑→↓  ·  ⇧ for 10'],
      ],
    },
    {
      title: 'View',
      keys: [
        ['Zoom in / out', `${mod}+  ·  ${mod}−`],
        ['Zoom to 100%', '⇧0'],
        ['Zoom to fit', `⇧1  ·  ${mod}0`],
        ['Zoom to selection', '⇧2'],
        ['Outline', `${mod}Y`],
        ['Pixel preview', '⌃P'],
        ['Layout grids', '⌃G'],
        ['Rulers', '⇧R'],
        ['Keylines', '⇧K'],
        ['Hide UI', `${mod}\\`],
        ['Measure', '⌥ hover'],
        ['Keyboard shortcuts', '⌃⇧?'],
      ],
    },
  ];
}

/** Figma's Keyboard shortcuts panel (⌃⇧?): every shortcut, searchable. */
export function ShortcutsPanel({ mod, logo, onClose }: { mod: string; logo: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.focus(), []);
  const q = query.trim().toLowerCase();
  const list = groups(mod, logo)
    .map((g) => ({ ...g, keys: q ? g.keys.filter(([name, key]) => name.toLowerCase().includes(q) || key.toLowerCase().includes(q)) : g.keys }))
    .filter((g) => g.keys.length);
  return (
    <div className="mvs-rename-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="mvs-menu-pop mvs-keys-pop"
        role="dialog"
        aria-label="Keyboard shortcuts"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
        }}
      >
        <div className="mvs-keys-head">
          <div className="mvs-rename-title">Keyboard shortcuts</div>
          <input ref={box} className="mvs-field" placeholder="Search…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search shortcuts" />
        </div>
        <div className="mvs-keys-grid">
          {list.map((g) => (
            <section key={g.title}>
              <h4>{g.title}</h4>
              <dl>
                {g.keys.map(([name, key]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>{key}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          {!list.length && <p className="mvs-rename-more">No shortcuts match.</p>}
        </div>
      </div>
    </div>
  );
}
