'use client';

import { LIST_AHEAD, LIST_STEP, showingLine } from '@/lib/inspirations/listing';
import { useAsync } from './useAsync';
import { inspirationsApi } from '@/lib/inspirations/api';
import { isJourney } from '@/lib/inspirations/journeys';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { FLOW_PARAM } from './FlowPreview';
import { flowActionPhrase, type App, type Flow, type Screen } from '@/lib/inspirations/types';
import { AppLogo } from './AppLogo';
import { FlowSelectRing, useFlowSelection } from './FlowSelect';
import { FlowStripShot } from './FlowStripShot';
import { EmptyState } from './EmptyState';
import { ChevronDownIcon, CloseIcon, PlayOutlineIcon, SearchIcon } from './Icons';

/**
 * Browsing flows as journeys rather than as cards.
 *
 * A flow only means anything in sequence, so each one is laid out as the strip
 * of screens you would actually walk, at a size you can read, scrolling
 * sideways. The list down the left is the app's flow tree: sections in the
 * order they were walked, with the journeys that branch off a section and
 * return to it nested beneath it, to any depth — "Calendar" holding "Editing
 * ovulation" and "Filtering calendar". Branches collapse, because an app with
 * forty journeys is otherwise a wall.
 *
 * Selecting in the tree scrolls the strip into view rather than filtering to
 * it: the point of the page is to browse across journeys, and losing the rest
 * of them on every click works against that.
 */

export type Entry = { flow: Flow; screens: Screen[] };

export type Node = { entry: Entry; children: Node[]; depth: number };

/**
 * Nests flows by `parentId`, keeping the order they were recorded in. A parent
 * that is missing from the list leaves its children at the top level rather
 * than losing them.
 */
export function buildTree(entries: Entry[]): Node[] {
  const byId = new Map(entries.map((entry) => [entry.flow.id, entry]));
  const childrenOf = new Map<string | null, Entry[]>();
  for (const entry of entries) {
    const parent = entry.flow.parentId && byId.has(entry.flow.parentId) && entry.flow.parentId !== entry.flow.id ? entry.flow.parentId : null;
    if (!childrenOf.has(parent)) childrenOf.set(parent, []);
    childrenOf.get(parent)!.push(entry);
  }
  const seen = new Set<string>();
  const build = (parent: string | null, depth: number): Node[] =>
    (childrenOf.get(parent) ?? [])
      .filter((entry) => !seen.has(entry.flow.id) && seen.add(entry.flow.id))
      .map((entry) => ({ entry, depth, children: build(entry.flow.id, depth + 1) }));
  return build(null, 0);
}

function flatten(nodes: Node[]): Node[] {
  return nodes.flatMap((node) => [node, ...flatten(node.children)]);
}

/** Keeps the nodes that match and every ancestor of a match, so a hit is never orphaned. */
export function prune(nodes: Node[], matches: (entry: Entry) => boolean): Node[] {
  return nodes
    .map((node) => {
      const children = prune(node.children, matches);
      return matches(node.entry) || children.length ? { ...node, children } : null;
    })
    .filter((node): node is Node => Boolean(node));
}

export function FlowsBrowser({ entries, apps }: { entries: Entry[]; apps: Map<string, App> }) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const picking = useFlowSelection(entries.map((e) => e.flow), apps);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const searchRef = useRef<HTMLInputElement>(null);
  const params = useSearchParams();

  const tree = useMemo(() => buildTree(entries), [entries]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return tree;
    return prune(tree, (entry) => {
      const app = apps.get(entry.flow.appId);
      return (
        entry.flow.name.toLowerCase().includes(needle) ||
        (app?.name ?? '').toLowerCase().includes(needle) ||
        entry.screens.some((screen) => screen.name.toLowerCase().includes(needle))
      );
    });
  }, [tree, apps, query]);

  // The stream reads in tree order — a section, then the journeys that branch
  // from it — so the rail and the strips agree about what comes next.
  // A section with one screen of its own (Home, Images…) is a heading in the rail, not a "1 screen" strip — and
  // not a flow in any count (journeys.ts).
  const ordered = useMemo(() => flatten(visible).filter((node) => isJourney(node.entry.flow)), [visible]);

  // The strips come a batch at a time, as every list of flows (listing.ts); the rail on the left lists them all.
  const orderedKey = `${query}:${ordered.map((node) => node.entry.flow.id).join(',')}`;
  const [shown, setShown] = useState<{ key: string; count: number }>({ key: orderedKey, count: LIST_STEP.flows });
  if (shown.key !== orderedKey) setShown({ key: orderedKey, count: LIST_STEP.flows });
  const shownRows = ordered.slice(0, shown.count);
  const moreRows = shownRows.length < ordered.length;
  const [rowsEnd, setRowsEnd] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!rowsEnd || !moreRows) return;
    const near = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setShown((prev) => ({ ...prev, count: prev.count + LIST_STEP.flows }));
    }, { rootMargin: LIST_AHEAD });
    near.observe(rowsEnd);
    return () => near.disconnect();
  }, [rowsEnd, moreRows, shownRows.length]);
  // A journey picked in the rail that isn't shown yet: the strips are brought down to it first, then it's scrolled to.
  const pendingJump = useRef<string | null>(null);
  useEffect(() => {
    const id = pendingJump.current;
    if (!id) return;
    pendingJump.current = null;
    rowRefs.current.get(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [shown.count]);

  const toggle = (flowId: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(flowId)) next.delete(flowId);
      else next.add(flowId);
      return next;
    });
  };

  const jumpTo = (flowId: string) => {
    setSelected(flowId);
    // A heading-only section has no strip: its first journey stands in for it.
    const target = ordered.find((node) => node.entry.flow.id === flowId) ?? ordered.find((node) => node.entry.flow.parentId === flowId);
    if (!target) return;
    const at = ordered.indexOf(target);
    if (at >= shown.count) {
      setShown((prev) => ({ ...prev, count: at + LIST_STEP.flows }));
      pendingJump.current = target.entry.flow.id;
    } else rowRefs.current.get(target.entry.flow.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  /**
   * One journey in the rail: its name, a chevron when journeys branch from
   * it, and those branches beneath. Screens are not listed here — a journey
   * is the unit, and its screens are the strip on the right — so the rail
   * reads as the app's map, the way a flow library's does.
   */
  const renderNode = (node: Node) => {
    const { flow } = node.entry;
    const hasChildren = node.children.length > 0;
    const isCollapsed = collapsed.has(flow.id) && !query.trim();
    return (
      <li key={flow.id} className="ins-flowtree-node" style={{ '--depth': node.depth } as React.CSSProperties}>
        <div className={`ins-flowtree-row ${selected === flow.id ? 'is-active' : ''} ${node.depth === 0 ? 'is-root' : ''}`}>
          <button type="button" className="ins-flowtree-name" onClick={() => jumpTo(flow.id)}>
            {flow.name}
          </button>
          {hasChildren && (
            <button
              type="button"
              className="ins-flowtree-toggle"
              aria-label={isCollapsed ? `Expand ${flow.name}` : `Collapse ${flow.name}`}
              aria-expanded={!isCollapsed}
              onClick={() => toggle(flow.id)}
            >
              <ChevronDownIcon size={13} className={`ins-flows-chevron ${isCollapsed ? 'is-collapsed' : ''}`} />
            </button>
          )}
        </div>
        {hasChildren && !isCollapsed && <ul className="ins-flowtree-children">{node.children.map(renderNode)}</ul>}
      </li>
    );
  };

  return (
    <div className="ins-flows-layout">
      <aside className="ins-flows-nav" aria-label="Flows">
        <div className="ins-flows-search">
          <SearchIcon size={20} className="ins-flows-search-icon" />
          <input
            ref={searchRef}
            type="search"
            className="ins-flows-search-input"
            placeholder="Search…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search flows"
          />
          {/* The header search's own clear button, in place of the browser's. */}
          {query && (
            <button
              type="button"
              className="ins-search-clear ins-flows-search-clear"
              aria-label="Clear search"
              onClick={() => {
                setQuery('');
                searchRef.current?.focus();
              }}
            >
              <CloseIcon size={14} />
            </button>
          )}
        </div>

        {visible.length > 0 && (
          <nav>
            <ul className="ins-flowtree">{visible.map(renderNode)}</ul>
          </nav>
        )}
      </aside>

      <div className="ins-flows-stream">
        {/* Nothing matched the search: the playful empty state, in place of the strips. */}
        {visible.length === 0 && (
          <EmptyState play="inline" title="No flows found" />
        )}
        {shownRows.map((node) => (
          <FlowRow
            key={node.entry.flow.id}
            entry={node.entry}
            parent={node.entry.flow.parentId ? entries.find((e) => e.flow.id === node.entry.flow.parentId)?.flow ?? null : null}
            app={apps.get(node.entry.flow.appId)}
            active={selected === node.entry.flow.id}
            picked={picking.isSelected(node.entry.flow.id)}
            onTogglePick={() => picking.toggle(node.entry.flow.id)}
            registerRef={(el) => {
              if (el) rowRefs.current.set(node.entry.flow.id, el);
              else rowRefs.current.delete(node.entry.flow.id);
            }}
          />
        ))}
        {moreRows && <div ref={setRowsEnd} aria-hidden />}
        {moreRows && <p className="ins-list-showing">{showingLine(shownRows.length, ordered.length, 'flow')}</p>}
      </div>
      {picking.bar}
    </div>
  );
}

/**
 * One journey: its screens in order, scrolling sideways, with the name and
 * screen count beneath. The whole strip links to the preview overlay, which is
 * where the journey is actually walked. A branch names the flow it branches
 * from, so a row read on its own still says where it sits.
 */
function FlowRow({
  entry,
  parent,
  app,
  active,
  picked,
  onTogglePick,
  registerRef,
}: {
  entry: Entry;
  parent: Flow | null;
  app?: App;
  active: boolean;
  picked: boolean;
  onTogglePick: () => void;
  registerRef: (node: HTMLDivElement | null) => void;
}) {
  const params = useSearchParams();
  const { flow } = entry;
  // A strip given no screens brings its own flow's as it comes into the list (an app's page holds none: only the
  // strips shown, 4 at a time, ask).
  const needs = entry.screens.length === 0 && flow.screenIds.length > 0;
  const { data: fetched } = useAsync(() => (needs ? inspirationsApi.getFlow(flow.id) : Promise.resolve(null)), `flow-row:${needs ? flow.id : ''}`);
  const screens = needs ? fetched?.screens ?? [] : entry.screens;

  const href = (() => {
    const sp = new URLSearchParams(params.toString());
    sp.set(FLOW_PARAM, flow.id);
    return `?${sp.toString()}`;
  })();

  return (
    <div ref={registerRef} className={`ins-flows-row ${active ? 'is-active' : ''} ${picked ? 'is-selected' : ''}`}>
      <div className="ins-flows-row-meta">
        <Link href={href} scroll={false} className="ins-flows-row-title">
          <span className="ins-flows-row-play" aria-hidden>
            <PlayOutlineIcon size={16} />
          </span>
          <span className="ins-flows-row-text">
            <span className="ins-flows-row-name">
              {parent && <span className="ins-flows-row-parent">{parent.name} › </span>}
              {flow.name}
            </span>
            <span className="ins-flows-row-sub">
              {flow.screenIds.length} screen{flow.screenIds.length === 1 ? '' : 's'}
              {app ? ` · ${app.name}` : ''}
            </span>
          </span>
        </Link>
        {/* The logo's corner: the select circle takes its place on hover. */}
        <span className="ins-flows-row-corner">
          {app && <AppLogo app={app} size={40} className="ins-flows-row-logo" />}
          <FlowSelectRing flow={flow} selected={picked} onToggle={onTogglePick} />
        </span>
      </div>

      <div className="ins-flows-row-strip">
        {screens.map((screen, index) => {
          // The move that led to this step is kept in the data and read out to
          // assistive tech; the strip itself shows only the screens.
          const action = flow.steps?.find((step) => step.screenId === screen.id)?.action ?? null;
          const phrase = index > 0 ? flowActionPhrase(action) : '';
          return (
            <FlowStripShot
              key={screen.id}
              flow={flow}
              screen={screen}
              app={app}
              href={href}
              label={`Step ${index + 1} of the ${flow.name} flow${phrase ? `, reached by ${phrase.toLowerCase()}` : ''}`}
            />
          );
        })}
        {screens.length === 0 && (
          <p className="ins-muted ins-flows-row-missing">
            This flow&rsquo;s screens are not published — check the licence and the build report.
          </p>
        )}
      </div>
    </div>
  );
}
