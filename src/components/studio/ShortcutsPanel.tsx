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
        ['Scale', 'K'],
        ['Hand', 'H  ·  Space'],
        ['Artboard', 'F  ·  A'],
        ['Slice', 'S'],
        ['Rectangle', 'R'],
        ['Ellipse', 'O'],
        ['Line', 'L'],
        ['Arrow', '⇧L'],
        ['Pen', 'P'],
        ['Colour picker', 'I'],
        ...(logo
          ? ([
              ['Text', 'T'],
              ['Pencil', '⇧P'],
              ['Brush', 'B'],
              ['Blob brush', '⇧B'],
              ['Knife', '⌥K'],
              ['Curvature', '⇧~'],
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
        ...(logo ? ([['Paste in back', `${mod}B`]] as [string, string][]) : []),
        ['Duplicate', `${mod}D`],
        ['Copy as PNG', `⇧${mod}C`],
        ['Copy properties', `⌥${mod}C`],
        ['Paste properties', `⌥${mod}V`],
        ['Copy code', 'C'],
        ['Place image', `⇧${mod}K`],
        ['Place reference picture', `⇧${mod}P`],
        ['Export', `⇧${mod}E`],
        ['Find a layer', `${mod}F`],
        ['Find and replace text', `⌥${mod}F`],
        ['Save', `${mod}S`],
        ['Save to version history', `⌥${mod}S`],
        ['Save local copy', `⌥⇧${mod}S`],
        ['Delete', '⌫'],
        ['Delete point and heal', '⇧⌫'],
      ],
    },
    {
      title: 'Selection',
      keys: [
        ['Select all', `${mod}A`],
        ['Select inverse', `⇧${mod}A`],
        ['Select matching layers', `⌥${mod}A`],
        ['Select inside / deeper', 'Double-click  ·  ↵'],
        ['Select parent', 'Esc  ·  ⇧↵  ·  \\'],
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
        ['Outline stroke', `⇧${mod}O`],
        ['Use as mask', mod === '⌘' ? '⌃⌘M' : 'Ctrl+Alt+M'],
        ['Union', '⌥⇧U'],
        ['Subtract', '⌥⇧S'],
        ['Intersect', '⌥⇧I'],
        ['Exclude', '⌥⇧E'],
        ['Opacity', '1 to 9  ·  0 for 100%'],
        ['Swap fill and stroke', '⇧X'],
        ['Remove fill / stroke', '⌥/  ·  ⇧/'],
        ['Split', 'X'],
        ['Join', 'J'],
        ['Join points', `${mod}J`],
        ['Smooth join points', `⇧${mod}J`],
        ['Flip horizontal', '⇧H'],
        ['Flip vertical', '⇧V'],
        ['Create component', `⌥${mod}K`],
        ['Detach instance', `⌥${mod}B`],
        ['Go to main component', mod === '⌘' ? '⌃⌥⌘K' : 'Ctrl+Alt+Shift+K'],
        ['Insert component', '⇧I'],
        ['Show components', '⌥2'],
        ['Multi-edit variants', 'Q'],
        ['Convert to slot', `⇧${mod}S`],
      ],
    },
    ...(logo
      ? [
          {
            title: 'Text',
            keys: [
              ['Edit text', '↵  ·  Double-click'],
              ['Finish editing', `Esc  ·  ${mod}↵`],
              ['Bold', `${mod}B`],
              ['Italic', `${mod}I`],
              ['Underline', `${mod}U`],
              ['Strikethrough', `⇧${mod}X`],
              ['Bigger / smaller', `⇧${mod}>  ·  ⇧${mod}<`],
              ['Heavier / lighter', `⌥${mod}>  ·  ⌥${mod}<`],
              ['Bulleted / numbered list', `⇧${mod}8  ·  ⇧${mod}7`],
              ['Start a list while typing', '-  ·  *  ·  1.  then Space'],
              ['List level in / out', `Tab  ·  ⇧Tab  ·  ${mod}]  ·  ${mod}[`],
              ['Align left / centre / right / justify', `⌥${mod}L  ·  T  ·  R  ·  J`],
              ['Letter spacing', '⌥,  ·  ⌥.'],
              ['Line height', '⌥⇧,  ·  ⌥⇧.'],
              ['Fit box to words', 'Double-click a side'],
            ] as [string, string][],
          },
        ]
      : []),
    {
      title: 'Arrange',
      keys: [
        ['Bring forward', `${mod}]`],
        ['Send backward', `${mod}[`],
        ['Bring to front', `]  ·  ⌥${mod}]`],
        ['Send to back', `[  ·  ⌥${mod}[`],
        ['Align left / centre / right', '⌥A  ·  ⌥H  ·  ⌥D'],
        ['Align top / middle / bottom', '⌥W  ·  ⌥V  ·  ⌥S'],
        ['Distribute', '⌃⌥H  ·  ⌃⌥V'],
        ['Tidy up', '⌃⌥T'],
        ['Resize to fit', `⌥⇧${mod}R`],
        ['Nudge', '←↑→↓  ·  ⇧ for more'],
        ['Bigger / smaller by a nudge', `${mod} and arrows`],
      ],
    },
    {
      title: 'View',
      keys: [
        ['Zoom in / out', `${mod}+  ·  ${mod}−`],
        ['Zoom tool', 'Hold Z  ·  ⌥Z out'],
        ['Zoom to 100%', `⇧0  ·  ${mod}0`],
        ['Zoom to fit', '⇧1'],
        ['Zoom to selection', '⇧2'],
        ['Next / previous artboard', 'N  ·  ⇧N'],
        ['Next / previous page', 'Page down  ·  Page up'],
        ['Outline', `${mod}Y`],
        ['Pixel preview', '⌃P'],
        ['Layout grids', '⌃G'],
        ['Snap to pixel grid', `⇧${mod}'`],
        ['Pixel grid', "⇧'"],
        ['Rulers', '⇧R'],
        ['Keylines', '⇧K'],
        ['Hide UI', `${mod}\\  ·  ${mod}.`],
        ['Collapse side panels', `⇧${mod}\\`],
        ['Measure', '⌥ hover'],
        ['Quick actions', `${mod}K  ·  ${mod}/`],
        ['Keyboard shortcuts', '⌃⇧?'],
      ],
    },
    {
      title: 'Vector edit',
      keys: [
        ['Move', 'V'],
        ['Lasso', 'Q'],
        ['Pen', 'P'],
        ['Paint', 'B'],
        ['Bend', 'N'],
        ['Cut', 'K'],
        ['Erase', 'E'],
        ['Shape builder', 'M'],
        ['Variable width', '⇧W'],
        ['Done', 'Esc  ·  ↵'],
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
