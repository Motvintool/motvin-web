export const DARK_QUERY = '(prefers-color-scheme: dark)';

/** Runs before the page paints (studio layout), so a dark Studio page never flashes white.
 *  Reads the same settings key as readSettings() in files.ts. */
export const THEME_SCRIPT = `try{var t=(JSON.parse(localStorage.getItem('motvin-studio-settings')||'{}').theme)||'dark';if(t==='system')t=matchMedia('${DARK_QUERY}').matches?'dark':'light';document.documentElement.dataset.studioTheme=t}catch(e){}`;
