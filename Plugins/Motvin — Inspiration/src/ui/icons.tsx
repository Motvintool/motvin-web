/**
 * The panel's icons, all drawn here on one grid (24x24), at one line weight (1.9), filling about the same area
 * (3.5-20.5), with square line ends and sharp corners (circles stay circles), so they look the same size and weight side by side. The
 * website's icon files are no longer used here: they were filled shapes at other weights.
 */

const paths = {
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></>,
  // The dropdown arrow: flat-cut ends (butt) instead of square caps, so the two arms end crisp and pointed.
  chevron: <path d="M5.5 9 12 15.5 18.5 9" stroke-linecap="butt" />,
  sun: <><circle cx="12" cy="12" r="3.5" /><path d="M12 3.5V6M12 18v2.5M3.5 12H6M18 12h2.5M6 6l1.8 1.8M16.2 16.2 18 18M6 18l1.8-1.8M16.2 7.8 18 6" /></>,
  moon: <><path d="M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1Z" /><path d="M17.5 3v4M15.5 5h4" /></>,
  auto: <><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor" /></>,
  // Menu: motvin.com's lines (profile-menu-lines.svg) at full size, drawn at the moon's size and weight beside it: left-aligned, long, medium, short.
  menu: <path d="M3 5h18M3 12h12M3 19h8" />,
  // Filter: the earlier icon (motvin.com's filter.svg) scaled to this grid: a line and a ring, a ring and a line.
  filter: <><path d="M1.5 7.2H10.8M22.5 16.8H13.2" stroke-width="2.2" /><circle cx="18" cy="7.2" r="3.6" stroke-width="2.2" /><circle cx="6" cy="16.8" r="3.6" stroke-width="2.2" /></>,
  // Reset: two straight arrows turning a square loop, in the sharp style of Select and Shuffle (no curves).
  reset: <><path d="M4 11.5V6.5h14.5" /><path d="m15.5 3.5 3 3-3 3" /><path d="M20 12.5v5H5.5" /><path d="m8.5 20.5-3-3 3-3" /></>,
  screens: <path d="M6.5 3h11v18h-11Z" />,
  flows: <><rect x="3" y="6" width="6" height="12" /><rect x="15" y="6" width="6" height="12" /><path d="M10.5 12h3" /></>,
  // Plus: snapped to whole pixels (crispEdges) so the small "+ Add" stays sharp, not blurred.
  plus: <path d="M12 4v16M4 12h16" shape-rendering="crispEdges" />,
  // Check: flat-cut ends (butt) like the dropdown arrow, so the short and long arms end crisp.
  check: <path d="M4 12.5l5 5L20 6.5" stroke-linecap="butt" />,
  // The classic paste clipboard, in the sharp style: a square board and the clip at its top.
  clipboard: <><path d="M15.5 4.5H19V21H5V4.5h3.5" /><path d="M8.5 3h7v3.5h-7Z" /></>,
  // A hexagon with a centre circle (the shape chosen for Settings), in the sharp style of the rest.
  settings: <><path d="M12 2.5 20.5 7.25v9.5L12 21.5l-8.5-4.75v-9.5Z" /><circle cx="12" cy="12" r="3" /></>,
  history: <><path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.5" /><path d="M4 4v4.5h4.5" /><path d="M12 8v4l3 2" /></>,
  external: <><path d="M11 4H4v16h16v-7" /><path d="M14 4h6v6" /><path d="M20 4 11 13" /></>,
  login: <><path d="M14 4.5h5.5v15H14" /><path d="M10 8l4 4-4 4" /><path d="M3.5 12H14" /></>,
  logout: <><path d="M14 4.5h5.5v15H14" /><path d="M8.5 8 4.5 12l4 4" /><path d="M4.5 12H15" /></>,
  close: <path d="M5.5 5.5l13 13M18.5 5.5l-13 13" />,
  // The account menu (drawn like motvin.com's profile menu).
  party: <><path d="M3.5 20.5 8.5 5.5l10 10Z" /><path d="M14 3v3M18 10h3M16.5 7.5 19.5 4.5" /></>,
  // The open-link arrow: flat-cut ends like the dropdown arrow and tick.
  arrow: <path d="M6 18 18 6M8 6h10v10" stroke-linecap="butt" />,
  instagram: <><rect x="4" y="4" width="16" height="16" rx="5" /><circle cx="12" cy="12" r="3.8" /><path d="M16.8 7.2h.01" /></>,
  // Quick actions in the bottom bar.
  // Note: a sticky note with its corner folded.
  note: <><path d="M4 4h16v10l-6 6H4Z" /><path d="M14 20v-6h6" /><path d="M8 9h8M8 13h4" /></>,
  // Compare's ← → (motvin.com previous-arrow.svg / next-arrow.svg): a straight shaft and an open head, square ends.
  previous: <path d="M22 12H4M9 19l-7-7 7-7" />,
  // Back: a sharp left arrow (flat ends, pointed tip), like the chevron and tick.
  // Remove: a sharp × (flat ends), for deleting a saved note.
  remove: <path d="M6 6l12 12M18 6L6 18" stroke-linecap="butt" />,
  // Moodboard: a board of mixed tiles (one tall, two stacked), square corners like the rest.
  moodboard: <path d="M4 4h16v16H4zM11 4v16M11 12h9" stroke-linecap="butt" />,
  // Colours: a circle with its left half filled, matching Compare's half fill.
  palette: <><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor" stroke="none" /></>,
  // Open on Motvin: a globe (the website).
  globe: <><circle cx="12" cy="12" r="8" /><path d="M4 12h16M12 4c-3 3-3 13 0 16M12 4c3 3 3 13 0 16" stroke-linecap="butt" /></>,
  back: <path d="M11 5l-7 7 7 7M4.5 12H20" stroke-linecap="butt" />,
  next: <path d="M2 12h18M15 5l7 7-7 7" />,
  // Swap (Compare): two half-arrows passing each other, as on motvin.com.
  swap: <><path d="M5 9h14l-4.5-4.5" /><path d="M19 15H5l4.5 4.5" /></>,
  // Compare: a square split down the middle, one half filled (this side vs that side).
  compare: <><path d="M4 4h16v16H4Z" /><path d="M12 4v16" /><path d="M12 4h8v16h-8Z" fill="currentColor" /></>,
  // Select several: a box with a pointer at its corner, like selecting in Figma.
  select: <><path d="M3.5 3.5h16v7.5" /><path d="M3.5 3.5v16H11" /><path d="M14 14 21 16.4 18 17.6 16.6 20.8Z" stroke-miterlimit="10" /></>,
  // Shuffle: the crossed arrows, with straight lines and sharp turns instead of curves.
  shuffle: <><path d="M3 17h4.5l9-10H21" /><path d="M3 7h4.5l2.6 2.9" /><path d="M13.9 14.1l2.6 2.9H21" /><path d="m18 4 3 3-3 3" /><path d="m18 14 3 3-3 3" /></>,
  up: <path d="M12 20V4M5.5 10.5 12 4l6.5 6.5" />,
  play: <path d="M6.5 4v16L20 12Z" />,
  grid: <><rect x="4" y="4" width="7" height="7" /><rect x="13" y="4" width="7" height="7" /><rect x="4" y="13" width="7" height="7" /><rect x="13" y="13" width="7" height="7" /></>,
  empty: <><path d="M4 3h16v18H4Z" /><path d="M9 9h6M9 13h3" /><circle cx="15.5" cy="15.5" r="3" fill="none" /><path d="m18 18 3 3" /></>,
};

export type IconName = keyof typeof paths;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg class="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}
