'use client';

import { useState, type ReactNode } from 'react';
import type { BooleanOp } from '@/lib/studio/boolean';
import { ContextMenu, ToolIcon, type MenuItem } from './MenuBar';
import { VarPickButton, type VarTools } from './VariablesUI';

/** What the buttons beside a picked layer's name do; one left out isn't shown. */
export type QuickTools = {
  /** Create component; with several layers picked, also one from each, or a set. Null on a component. */
  component: { create: () => void; many?: () => void; set?: () => void } | null;
  mask: { on: boolean; run: () => void };
  /** `now`: the picked boolean group's operation. */
  bool: { now: BooleanOp | null; run: (op: BooleanOp) => void; flatten: () => void };
  edit?: () => void;
  /** A main component: another variant of it. */
  variant?: () => void;
  /** A variant: the same layers in the set's others, edited together. */
  multi?: { on: boolean; run: () => void };
  /** Only when other artboards have matching layers. */
  matching?: () => void;
  /** Editable text: its words can follow a variable. */
  text?: { bound: string | null; words: string; onBind: (id: string) => void };
  /** A component's own commands. */
  more?: MenuItem[];
  mod: string;
};

const OPS: { op: BooleanOp; label: string; key: string }[] = [
  { op: 'union', label: 'Union', key: '⌥⇧U' },
  { op: 'subtract', label: 'Subtract', key: '⌥⇧S' },
  { op: 'intersect', label: 'Intersect', key: '⌥⇧I' },
  { op: 'exclude', label: 'Exclude', key: '⌥⇧E' },
];
/** The operation used last: what the button does, like Figma's. */
let lastOp: BooleanOp = 'union';
const remember = (op: BooleanOp) => {
  lastOp = op;
};

const Icon = ({ children }: { children: ReactNode }) => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);
const COMPONENT = (
  <path d="M12 3.5l2.8 2.8L12 9.1 9.2 6.3zM17.7 9.2l2.8 2.8-2.8 2.8-2.8-2.8zM6.3 9.2L9.1 12l-2.8 2.8L3.5 12zM12 14.9l2.8 2.8-2.8 2.8-2.8-2.8z" />
);
const MASK = (
  <>
    <circle cx="12" cy="12" r="7.5" />
    <path d="M12 4.5a9.6 9.6 0 010 15 7.5 7.5 0 010-15z" fill="currentColor" fillOpacity="0.35" />
  </>
);
const EDIT = <path d="M7.5 6h9M7.5 18h9M6 7.5v9M18 7.5v9M4.5 4.5h3v3h-3zM16.5 4.5h3v3h-3zM4.5 16.5h3v3h-3zM16.5 16.5h3v3h-3z" />;
const MATCHING = (
  <path d="M9 4.5H6A1.5 1.5 0 004.5 6v3M15 4.5h3A1.5 1.5 0 0119.5 6v3M9 19.5H6A1.5 1.5 0 014.5 18v-3M15 19.5h3a1.5 1.5 0 001.5-1.5v-3M12 9l3 3-3 3-3-3z" />
);
const VARIANT = <path d="M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM16.5 13.5v6M13.5 16.5h6" />;
const MULTI = <path d="M4.5 8.5v-4h4M19.5 15.5v4h-4M8.5 8.5h11v0M8.5 8.5h7v7h-7zM4.5 15.5v4h4M19.5 8.5v-4h-4" />;
const MORE = <path d="M6 12h.01M12 12h.01M18 12h.01" strokeWidth="2.4" />;
const DOWN = <path d="m8 10.5 4 4 4-4" />;

function Btn({
  label,
  onClick,
  on,
  menu,
  slim,
  children,
}: {
  label: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  on?: boolean;
  menu?: boolean;
  slim?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`mvs-icon-btn mvs-quick-btn${on ? ' is-on' : ''}${slim ? ' is-slim' : ''}`}
      aria-label={label}
      aria-pressed={on}
      aria-haspopup={menu ? 'menu' : undefined}
      data-tip={label}
      onClick={onClick}
    >
      <Icon>{children}</Icon>
    </button>
  );
}

/**
 * The quick actions beside the picked layer's name, like Figma's: Create component, Use as mask, the boolean used last
 * with a menu of them all, and Edit object. Text and main components keep the less used ones in a menu.
 */
export function QuickActions({ tools, editing, variables }: { tools: QuickTools; editing?: boolean; variables?: VarTools | null }) {
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; of: 'component' | 'bool' | 'more' } | null>(null);
  const [last, setLast] = useState(lastOp);
  const { component, mask, bool, edit, variant, multi, matching, text, more, mod } = tools;
  const op = bool.now ?? last;
  const run = (next: BooleanOp) => {
    remember(next);
    setLast(next);
    bool.run(next);
  };
  const open = (of: 'component' | 'bool' | 'more') => (e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu(menu?.of === of ? null : { at: { x: r.left, y: r.bottom + 4 }, of });
  };
  // Points being edited: only the way back, like Figma's pressed button.
  if (editing)
    return edit ? (
      <span className="mvs-quick">
        <Btn label="Done editing (↵)" on onClick={edit}>
          {EDIT}
        </Btn>
      </span>
    ) : null;

  const maskItem: MenuItem = {
    label: mask.on ? 'Remove mask' : 'Use as mask',
    icon: <Icon>{MASK}</Icon>,
    shortcut: mod === '⌘' ? '⌃⌘M' : 'Ctrl+Alt+M',
    onSelect: mask.run,
  };
  const boolItems: MenuItem[] = [
    ...OPS.map(({ op: o, label, key }): MenuItem => {
      const Shape = ToolIcon[o as 'union'];
      return { label, shortcut: key, icon: <Shape />, checked: bool.now ? bool.now === o : undefined, onSelect: () => run(o) };
    }),
    { kind: 'separator' },
    { label: 'Flatten', shortcut: `${mod}E`, icon: <ToolIcon.toPath />, onSelect: bool.flatten },
  ];
  /** Text and main components: mask and the booleans are in the menu, like Figma's. */
  const slim = !!text || !!variant;
  const items: Record<'component' | 'bool' | 'more', MenuItem[]> = {
    component: component
      ? [
          { label: 'Create component', shortcut: `⌥${mod}K`, onSelect: component.create },
          ...(component.many ? [{ label: 'Create multiple components', onSelect: component.many }] : []),
          ...(component.set ? [{ label: 'Create component set', onSelect: component.set }] : []),
        ]
      : [],
    bool: boolItems,
    more: slim ? [maskItem, { kind: 'separator' }, ...boolItems, ...(more?.length ? [{ kind: 'separator' } as const, ...more] : [])] : (more ?? []),
  };
  const Now = ToolIcon[op as 'union'];
  return (
    <span className="mvs-quick">
      {matching && (
        <Btn label={`Select matching layers (⌥${mod}A)`} onClick={matching}>
          {MATCHING}
        </Btn>
      )}
      {text && variables && !text.bound && (
        <VarPickButton tools={variables} scope="content" current={null} onPick={text.onBind} label="Apply variable to text" value={text.words} />
      )}
      {multi && (
        <Btn label={`${multi.on ? 'Stop editing variants together' : 'Multi-edit variants'} (Q)`} on={multi.on} onClick={multi.run}>
          {MULTI}
        </Btn>
      )}
      {variant && (
        <Btn label="Add variant" onClick={variant}>
          {VARIANT}
        </Btn>
      )}
      {component && (
        <span className="mvs-quick-pair">
          <Btn label={`Create component (⌥${mod}K)`} onClick={component.create}>
            {COMPONENT}
          </Btn>
          {component.many && (
            <Btn label="Component options" menu slim onClick={open('component')}>
              {DOWN}
            </Btn>
          )}
        </span>
      )}
      {!slim && (
        <Btn label={`${mask.on ? 'Remove mask' : 'Use as mask'} (${mod === '⌘' ? '⌃⌘M' : 'Ctrl+Alt+M'})`} on={mask.on || undefined} onClick={mask.run}>
          {MASK}
        </Btn>
      )}
      {!slim && (
        <span className="mvs-quick-pair">
          <button
            type="button"
            className="mvs-icon-btn mvs-quick-btn"
            aria-label={`${OPS.find((o) => o.op === op)?.label} selection`}
            data-tip={`${OPS.find((o) => o.op === op)?.label} (${OPS.find((o) => o.op === op)?.key})`}
            onClick={() => run(op)}
          >
            <Now />
          </button>
          <Btn label="Boolean options" menu slim onClick={open('bool')}>
            {DOWN}
          </Btn>
        </span>
      )}
      {edit && (
        <Btn label="Edit object (↵)" onClick={edit}>
          {EDIT}
        </Btn>
      )}
      {items.more.length > 0 && (
        <Btn label="More actions" menu onClick={open('more')}>
          {MORE}
        </Btn>
      )}
      <ContextMenu at={menu?.at ?? null} items={menu ? items[menu.of] : []} onClose={() => setMenu(null)} />
    </span>
  );
}
