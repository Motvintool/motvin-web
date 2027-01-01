/**
 * How many cards (or rows) each place showed last time, and how many projects: the grey page while Studio loads shows
 * as many. Put on <html> before the page paints (SHOWN_SCRIPT, in the studio layout), where the skeleton's CSS reads it.
 */
const KEY = 'motvin-studio-shown';
/** The most grey cards (a tall, wide screen full), and projects. */
export const MOST_CARDS = 30;
export const MOST_PROJECTS = 8;
/** Before anything is known (a new computer). */
export const FIRST_CARDS = 8;

type Shown = { places?: Record<string, number>; projects?: number };

function readShown(): Shown {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? 'null') as Shown | null) ?? {};
  } catch {
    return {};
  }
}

/** A place's name, from its address: a project's id, or the view. (Templates has its own page: no grey cards.) */
const placeOf = (search: string) => {
  const q = new URLSearchParams(search);
  return q.get('project') || q.get('view') || 'files';
};

/** Keeps what's on the page now; `places` are the projects there still are. */
export function noteShown(place: string, cards: number, projects: string[]) {
  const was = readShown().places ?? {};
  const known = ['files', 'favourites', 'trash', ...projects];
  const places = Object.fromEntries(known.filter((k) => was[k] !== undefined).map((k) => [k, was[k]]));
  places[place] = cards;
  try {
    localStorage.setItem(KEY, JSON.stringify({ places, projects: projects.length } satisfies Shown));
  } catch {
    /* no storage: the usual number next time */
  }
}
export function forgetShown() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing kept */
  }
}

/** Sets the grey page up for the place in the address (going there inside Studio; SHOWN_SCRIPT does it on a full load). */
export function showPlace(list: boolean) {
  const { places, projects } = readShown();
  const place = placeOf(window.location.search);
  const d = document.documentElement.dataset;
  d.studioCards = String(place === 'templates' ? 0 : Math.min(MOST_CARDS, places?.[place] ?? FIRST_CARDS));
  d.studioProjects = String(Math.min(MOST_PROJECTS, Math.max(1, projects ?? 1)));
  d.studioList = String(list);
}

/** The same as `showPlace`, before the page's code is there. */
export const SHOWN_SCRIPT = `try{var s=JSON.parse(localStorage.getItem('${KEY}')||'null')||{},q=new URLSearchParams(location.search),p=q.get('project')||q.get('view')||'files',n=(s.places||{})[p],d=document.documentElement.dataset;d.studioCards=p==='templates'?0:Math.min(${MOST_CARDS},n==null?${FIRST_CARDS}:n);d.studioProjects=Math.min(${MOST_PROJECTS},Math.max(1,s.projects==null?1:s.projects));d.studioList=(JSON.parse(localStorage.getItem('motvin-studio-settings')||'{}').view)==='list'}catch(e){}`;

const over = (attr: string, box: string, most: number) =>
  Array.from({ length: most }, (_, i) => `html[${attr}="${i}"] ${box}>:nth-child(n+${i + 1})`).join(',') + '{display:none}';
/** Hides the grey cards, rows and projects past those numbers, and the layout that isn't used. */
export const SHOWN_CSS = [
  over('data-studio-cards', '.sth-bones', MOST_CARDS),
  over('data-studio-projects', '.sth-bones-projects', MOST_PROJECTS),
  `html:not([data-studio-cards]) .sth-bones>:nth-child(n+${FIRST_CARDS + 1}),html:not([data-studio-projects]) .sth-bones-projects>:nth-child(n+2){display:none}`,
  'html[data-studio-list="true"] .sth-bones--grid,html:not([data-studio-list="true"]) .sth-bones--list{display:none}',
].join('');
