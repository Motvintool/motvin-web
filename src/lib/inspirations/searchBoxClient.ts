import type { BoxScope } from './searchBoxTypes';

/**
 * The search box's answers from the site's server (/api/search-box, searchBox.ts): what it shows on a platform
 * (`q` null), or what the words find. Kept a short while, so Enter right after typing reuses the answer.
 */
const boxAnswers = new Map<string, { at: number; answer: Promise<unknown> }>();
export function fetchBox<T>(scope: BoxScope | null, q: string | null): Promise<T | null> {
  const key = `${scope ?? ''}|${q === null ? '\u0000' : q.trim()}`;
  const kept = boxAnswers.get(key);
  if (kept && Date.now() - kept.at < 30_000) return kept.answer as Promise<T | null>;
  const params = new URLSearchParams();
  if (scope) params.set('scope', scope);
  if (q !== null) params.set('q', q);
  const answer = fetch(`/api/search-box?${params}`)
    .then((r) => (r.ok ? (r.json() as Promise<T>) : null))
    .catch(() => null);
  boxAnswers.set(key, { at: Date.now(), answer });
  return answer;
}
