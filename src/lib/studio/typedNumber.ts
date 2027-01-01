/**
 * A number as it's typed in a field, sums included, like Figma's: "24*2", "100/3", "(12 + 4) * 2".
 * A sum that starts with an operator works from what's there now ("+10", "*2", "/2"; "-5" is just minus five).
 * Null when it isn't one.
 */
export function typedNumber(raw: string, now?: number): number | null {
  const text = raw.trim().replace(/×/g, '*').replace(/÷/g, '/').replace(/,(?=\d)/g, '.').replace(/\s*(?:px|°|%|x|deg)\s*$/i, ''); // prettier-ignore
  if (!text) return null;
  const relative = /^[+*/]/.test(text) && now !== undefined;
  let at = 0;
  const src = relative ? `${now}${text}` : text;
  const skip = () => {
    while (src[at] === ' ') at++;
  };
  const atom = (): number => {
    skip();
    if (src[at] === '-' || src[at] === '+') return src[at++] === '-' ? -atom() : atom();
    if (src[at] === '(') {
      at++;
      const v = sum();
      skip();
      if (src[at++] !== ')') return NaN;
      return v;
    }
    const m = /^\d*\.?\d+(?:e-?\d+)?|^\d+\.?/i.exec(src.slice(at));
    if (!m) return NaN;
    at += m[0].length;
    return parseFloat(m[0]);
  };
  const power = (): number => {
    const v = atom();
    skip();
    if (src[at] !== '^') return v;
    at++;
    return v ** power();
  };
  const product = (): number => {
    let v = power();
    for (skip(); src[at] === '*' || src[at] === '/'; skip()) v = src[at++] === '*' ? v * power() : v / power();
    return v;
  };
  function sum(): number {
    let v = product();
    for (skip(); src[at] === '+' || src[at] === '-'; skip()) v = src[at++] === '+' ? v + product() : v - product();
    return v;
  }
  const v = sum();
  skip();
  return at === src.length && Number.isFinite(v) ? v : null;
}
