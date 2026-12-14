'use client';

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { inspirationsApi } from '@/lib/inspirations/api';
import { countsOn } from '@/lib/inspirations/appCounts';
import { IMAGE_SIZE, optimizedImage } from '@/lib/inspirations/optimizedImage';
import { INSPIRATIONS_ROUTES } from '@/lib/inspirations/routes';
import { INDUSTRY_LABEL } from '@/lib/inspirations/taxonomy';
import type { LandingApp } from './useLandingLibrary';

/**
 * "Meet Motvin Buddy": a chat you can try. Each prompt chip asks Buddy a
 * question; the reply types out and brings real screens from the library
 * with it, then a follow-up question carries the conversation on. The
 * questions play on their own once the section is in view, one after another
 * in one endless conversation that scrolls up like a real chat; picking one
 * asks it next. Each question is typed into the ask box by itself, then
 * sent; the box is only for show (nothing can be typed in it).
 */

/** A question Buddy answers with a search; `compare` names two apps it sets side by side instead, as Buddy does. */
type Question = { ask: string; query: string; noun: string; compare?: [string, string] };

/** Each question, then the follow-up asked once its answer is in (each one a search with plenty of iOS screens). */
const PROMPTS: (Question & { follow: Question })[] = [
  {
    ask: 'Show me onboarding screens',
    query: 'onboarding',
    noun: 'onboarding screens',
    follow: { ask: 'And the permission prompts after it?', query: 'permission', noun: 'permission prompts' },
  },
  {
    ask: 'Find empty states',
    query: 'empty state',
    noun: 'empty states',
    follow: { ask: 'What about no search results?', query: 'no results', noun: 'no-results screens' },
  },
  {
    ask: 'How do apps design login?',
    query: 'login',
    noun: 'login screens',
    // A comparison, answered with the same card the library's Buddy shows: the two apps face to face.
    follow: { ask: 'Compare ChatGPT and Claude', query: '', noun: 'apps', compare: ['chatgpt', 'claude'] },
  },
];

const SHOT_COUNT = 4;
// How many results to look through for screens from different apps.
const SEARCH_LIMIT = 150;
// Paced like a real chat: the question typed at a person's speed (each key a little uneven), a beat before it's
// sent, Buddy thinking for a moment, then its words coming in.
const KEY_MS = 62;
const KEY_JITTER = 40;
const SEND_PAUSE = 450;
const ASK_DELAY = 500;
const MIN_TYPING = 1300;
const WORD_MS = 55;
// How long the first answer stays up before the follow-up is asked.
const FOLLOW_DELAY = 2600;
// How long a question's whole exchange stays up before the next question is asked, below it.
const AUTO_ADVANCE = 6500;
// The most exchanges kept in the chat; older ones, long scrolled out of view above, are let go.
const MAX_TURNS = 8;

type Shot = { id: string; appId: string; src: string; srcSet?: string };
/** Buddy's answer: how many screens match and a few of them, or for a comparison its own words. */
type Answer = { total: number; shots: Shot[]; text?: string; vs?: Versus };
/** Two apps face to face: each one's logo, name and category, then a row per fact (`lead`: the side with more). */
type VersusApp = { name: string; href: string; logo: string | null; category: string };
type Versus = { apps: [VersusApp, VersusApp]; rows: { label: string; values: [string, string]; lead?: number }[] };
/** What an exchange shows once Buddy has answered. */
type Reply = { text: string; shots: Shot[]; vs?: Versus };
/** One exchange in the chat: the question, then Buddy thinking, then its answer and screens (`done` once all in). */
type Turn = {
  id: number;
  ask: string;
  stage: 'asked' | 'typing' | 'answer';
  reply: string;
  shots: Shot[];
  vs?: Versus;
  done?: boolean;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Longest wait for a picture, so a slow one never holds the reply up.
const PRELOAD_TIMEOUT = 2500;
// decode() waits for the page to paint, which a background tab never does.
const DECODE_TIMEOUT = 300;

/** Loads a picture (and decodes it where the browser can), so it can be painted at once. */
function preload(shot: Shot): Promise<void> {
  const img = new Image();
  const loaded = new Promise<void>((resolve) => {
    img.onload = () => resolve();
    img.onerror = () => resolve();
  });
  if (shot.srcSet) img.srcset = shot.srcSet;
  img.src = shot.src;
  const ready = loaded.then(() => Promise.race([img.decode().catch(() => undefined), sleep(DECODE_TIMEOUT)]));
  return Promise.race([ready, sleep(PRELOAD_TIMEOUT)]);
}

/**
 * Two apps set side by side, the way the library's Buddy answers "Compare X and Y": both apps in one request, their
 * iOS screens and flows (the landing chat is iOS only), and a line on who has more of each.
 */
async function compareApps(ids: [string, string]): Promise<Answer> {
  const found = await inspirationsApi.appsByIds(ids);
  const sides = ids.map((id) => found.find((app) => app.id === id));
  if (!sides[0] || !sides[1]) return { total: 0, shots: [] };
  const both = sides.map((app) => {
    const counts = countsOn(app!, ['ios']);
    return {
      name: app!.name,
      href: INSPIRATIONS_ROUTES.app(app!),
      logo: inspirationsApi.mediaUrl(app!.logo),
      category: INDUSTRY_LABEL[app!.industry] ?? app!.industry,
      screens: counts.screens,
      flows: counts.flows,
    };
  });
  const [a, b] = both;
  const row = (label: string, key: 'screens' | 'flows') => ({
    label,
    values: [a[key].toLocaleString('en-US'), b[key].toLocaleString('en-US')] as [string, string],
    lead: a[key] === b[key] ? undefined : a[key] > b[key] ? 0 : 1,
  });
  const vs: Versus = {
    apps: [a, b].map(({ name, href, logo, category }) => ({ name, href, logo, category })) as [VersusApp, VersusApp],
    rows: [row('Screens', 'screens'), row('Flows', 'flows')],
  };
  const more = (key: 'screens' | 'flows') => (a[key] === b[key] ? null : a[key] > b[key] ? a : b);
  const screens = more('screens');
  const flows = more('flows');
  const parts = [
    screens
      ? `${screens.name} has more screens (${screens.screens})`
      : `they have the same number of screens (${a.screens})`,
    flows
      ? `${flows.name === screens?.name ? 'more' : `${flows.name} has more`} flows (${flows.flows})`
      : `the same number of flows (${a.flows})`,
  ];
  const text = `${parts[0].charAt(0).toUpperCase()}${parts[0].slice(1)}, and ${parts[1]}.`;
  return { total: a.screens + b.screens, shots: [], text, vs };
}

/** The library's answer to a prompt: how many screens match, and a few of them from different apps. */
async function findScreens(query: string): Promise<Answer> {
  // iOS only, the search page's default.
  const results = await inspirationsApi.search(
    query,
    undefined,
    undefined,
    { limit: SEARCH_LIMIT },
    { platform: 'ios', brief: '1' },
  );
  // iOS screens only, so the answer is always a row of phone screens.
  const pool = results.screens.filter((screen) => screen.platform === 'ios');
  const picked: typeof results.screens = [];
  const seen = new Set<string>();
  // One screen per app first. Only if there are too few apps, fill up with
  // more from the same apps, skipping any that look like a screen already
  // picked (the same step captured twice, say).
  for (const screen of pool) {
    if (picked.length < SHOT_COUNT && !seen.has(screen.appId)) {
      seen.add(screen.appId);
      picked.push(screen);
    }
  }
  for (const screen of pool) {
    if (picked.length >= SHOT_COUNT) break;
    const repeat = picked.some((p) => p === screen || (p.appId === screen.appId && p.name === screen.name));
    if (!repeat) picked.push(screen);
  }
  const shots = picked.flatMap((screen) => {
    const url = inspirationsApi.mediaUrl(screen.url);
    return url
      ? [
          {
            id: screen.id,
            appId: screen.appId,
            ...optimizedImage(url, IMAGE_SIZE.card),
          },
        ]
      : [];
  });
  await Promise.all(shots.map(preload));
  return { total: results.screenTotal, shots };
}

/** Buddy's mark in the chat: the library Buddy's glossy orb of drifting colours, while it thinks and beside its answer. */
function Orb() {
  return (
    <span className="lpi-buddy-orb" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

/** A value as a number, for the bars ("1,204" → 1204), or null when it isn't one. */
const asNumber = (value: string) =>
  /^[\d.,\s]+$/.test(value) && /\d/.test(value) ? Number(value.replace(/[^\d.]/g, '')) : null;

/**
 * The card the library's Buddy answers a comparison with: the two apps face to face ("vs" between), then a row per
 * fact, the two values at the ends over one bar split by their shares, the bigger side dark; a value both share is
 * said once.
 */
function VersusCard({ vs }: { vs: Versus }) {
  const [a, b] = vs.apps;
  return (
    <div className="lpi-buddy-vs" role="group" aria-label={`${a.name} and ${b.name} side by side`}>
      <div className="lpi-buddy-vs-head">
        {vs.apps.map((app, side) => (
          <Link
            href={app.href}
            className={`lpi-buddy-vs-app${side ? ' is-end' : ''}`}
            key={app.name}
            style={{ order: side * 2 }}
          >
            {app.logo ? <img src={app.logo} alt="" width={36} height={36} /> : null}
            <strong>{app.name}</strong>
            <span>{app.category}</span>
          </Link>
        ))}
        <span className="lpi-buddy-vs-badge" aria-hidden="true">
          vs
        </span>
      </div>
      {vs.rows.map(({ label, values: [x, y], lead }) => {
        if (x === y) {
          return (
            <div className="lpi-buddy-vs-row is-same" key={label}>
              <em>{label}</em>
              <span>{x === '—' ? 'Not known' : `${x} · both`}</span>
            </div>
          );
        }
        const nx = asNumber(x);
        const ny = asNumber(y);
        return (
          <div className="lpi-buddy-vs-row" key={label}>
            <div className="lpi-buddy-vs-line">
              <span className={lead === 0 ? 'is-lead' : undefined}>{x}</span>
              <em>{label}</em>
              <span className={lead === 1 ? 'is-lead' : undefined}>{y}</span>
            </div>
            {nx !== null && ny !== null && nx + ny > 0 ? (
              <div className="lpi-buddy-vs-bar" aria-hidden="true">
                <i
                  className={lead === 0 ? 'is-lead' : undefined}
                  style={{ flexGrow: Math.max(nx, (nx + ny) * 0.04) }}
                />
                <i
                  className={lead === 1 ? 'is-lead' : undefined}
                  style={{ flexGrow: Math.max(ny, (nx + ny) * 0.04) }}
                />
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function BuddySection({ apps }: { apps: LandingApp[] }) {
  const sectionRef = useRef<HTMLElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [started, setStarted] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [inView, setInView] = useState(false);
  // What the demo is typing into the ask box, or null (the box then shows its placeholder).
  const [autoText, setAutoText] = useState<string | null>(null);
  // Counts the questions asked, so a newer one cancels an older one still playing.
  const run = useRef(0);
  const [asked, setAsked] = useState(0);
  // The question (its run) whose whole exchange, follow-up included, has played out.
  const [finished, setFinished] = useState(0);
  const turnSeq = useRef(0);
  // How far the chat's content moved up when old exchanges were let go, to scroll back by.
  const trimmed = useRef(0);
  const answers = useRef(new Map<string, Promise<Answer>>());

  const answerFor = useCallback((question: Question) => {
    const key = question.compare ? `vs:${question.compare.join('+')}` : question.query;
    let loading = answers.current.get(key);
    if (!loading) {
      const finding = question.compare ? compareApps(question.compare) : findScreens(question.query);
      loading = finding.catch(() => ({ total: 0, shots: [] }));
      answers.current.set(key, loading);
    }
    return loading;
  }, []);

  /**
   * Asks one question and plays Buddy's answer to it, as the chat's newest exchange: the question, "Thinking…" while
   * the answer comes, then its words and what it shows.
   */
  const exchange = useCallback(async (ask: string, replying: Promise<Reply>, stale: () => boolean) => {
    const calm = reducedMotion();
    // The question is typed into the ask box first, key by key, then sent, as a visitor would.
    if (!calm) {
      for (let n = 1; n <= ask.length; n++) {
        if (stale()) {
          setAutoText(null);
          return false;
        }
        setAutoText(ask.slice(0, n));
        await sleep(KEY_MS + (Math.random() - 0.5) * KEY_JITTER);
      }
      await sleep(SEND_PAUSE);
      setAutoText(null);
      if (stale()) return false;
    }
    const turnId = ++turnSeq.current;
    const update = (patch: Partial<Turn>) =>
      setTurns((all) => all.map((turn) => (turn.id === turnId ? { ...turn, ...patch } : turn)));
    // At most MAX_TURNS kept: the oldest, long scrolled out of view above, are let go, their height noted so the
    // chat scrolls back by it.
    const shown = chatRef.current
      ? Array.from(chatRef.current.querySelectorAll<HTMLElement>(':scope > .lpi-buddy-turn'))
      : [];
    const extra = shown.length + 1 - MAX_TURNS;
    if (extra > 0 && shown[extra]) trimmed.current = shown[extra].offsetTop - shown[0].offsetTop;
    setTurns((all) => [
      ...all.slice(Math.max(0, all.length + 1 - MAX_TURNS)),
      { id: turnId, ask, stage: 'asked', reply: '', shots: [] },
    ]);
    await sleep(calm ? 0 : ASK_DELAY);
    if (stale()) return false;
    update({ stage: 'typing' });
    const [reply] = await Promise.all([replying, sleep(calm ? 0 : MIN_TYPING)]);
    if (stale()) return false;
    update({ stage: 'answer' });
    const words = reply.text.split(' ');
    for (let count = 1; count <= words.length; count++) {
      if (stale()) return false;
      update({ reply: words.slice(0, count).join(' ') });
      if (!calm) await sleep(WORD_MS);
    }
    update({ shots: reply.shots, vs: reply.vs, done: true });
    return true;
  }, []);

  const play = useCallback(
    async (index: number) => {
      const id = ++run.current;
      const stale = () => id !== run.current;
      const calm = reducedMotion();
      const prompt = PROMPTS[index];
      setAsked(id);
      setActive(index);
      setStarted(true);
      // The conversation carries on below what's there; only an exchange cut off mid-answer (a question picked while
      // another played) is dropped.
      setTurns((all) => all.filter((turn) => turn.done));
      // The follow-up's screens load while the first answer plays.
      answerFor(prompt.follow);

      // One of the demo's own questions, answered from the library.
      const replyTo = (question: Question): Promise<Reply> =>
        answerFor(question).then((answer) => ({
          text:
            answer.text ??
            (answer.total
              ? `Here are ${answer.total.toLocaleString('en-US')} ${question.noun} from iOS apps.`
              : `I can find ${question.noun} for you in Inspirations.`),
          shots: answer.shots,
          vs: answer.vs,
        }));

      if (!(await exchange(prompt.ask, replyTo(prompt), stale))) return;
      await sleep(calm ? 0 : FOLLOW_DELAY);
      if (stale()) return;
      if (await exchange(prompt.follow.ask, replyTo(prompt.follow), stale)) setFinished(id);
    },
    [answerFor, exchange],
  );

  // When old exchanges were let go, scrolls back by their height before paint, so nothing on screen moves.
  useLayoutEffect(() => {
    const chat = chatRef.current;
    if (!chat || !trimmed.current) return;
    chat.scrollTop -= trimmed.current;
    trimmed.current = 0;
  }, [turns]);

  // Keeps the newest message in view: the chat scrolls up as each one comes in, like a real one.
  useEffect(() => {
    const chat = chatRef.current;
    if (!chat) return;
    chat.scrollTo({ top: chat.scrollHeight, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [turns]);

  // Plays the first question when the section scrolls into view.
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.35 });
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (inView && !started) void play(0);
  }, [inView, started, play]);

  // Once the follow-up's answer is in, asks the next question below it, round and round, while it is on screen.
  const done = finished === asked && asked > 0;
  useEffect(() => {
    if (!inView || !done || reducedMotion()) return;
    const timer = setTimeout(() => void play((active + 1) % PROMPTS.length), AUTO_ADVANCE);
    return () => clearTimeout(timer);
  }, [inView, done, active, play]);

  // A picked question is asked next, in the same conversation, which then carries on from it.
  const pick = (index: number) => void play(index);

  const appById = new Map(apps.map((app) => [app.id, app]));

  return (
    <section className="lpi-buddy" ref={sectionRef} aria-labelledby="lpi-buddy-title">
      {/* Laid out like an AI product page: the words, a way in and the questions to try on the left; the chat on a
          soft panel on the right. */}
      <div className="lpi-buddy-layout">
        <div className="lpi-buddy-intro">
          <h2 className="lpi-title" id="lpi-buddy-title">
            Ask Motvin Buddy for any screen
          </h2>
          <p className="lpi-lead">
            Describe what you need in plain words. Buddy finds it across the library and takes you straight there.
          </p>
          <Link href={INSPIRATIONS_ROUTES.askBuddy(PROMPTS[active].ask)} className="lpi-tools-link">
            Ask Buddy
          </Link>
          <p className="lpi-buddy-try">Try asking</p>
          {/* The questions scroll upward in a loop: listed three times (one set is shorter than the window), the copies
              hidden from screen readers and the keyboard, so the list can slide one full set up and start again
              seamlessly. It never pauses, hover or not. */}
          <div className="lpi-buddy-chips-window">
            <div className="lpi-buddy-chips" role="group" aria-label="Try a question">
              {[...PROMPTS, ...PROMPTS, ...PROMPTS].map((prompt, n) => {
                const i = n % PROMPTS.length;
                const copy = n >= PROMPTS.length;
                return (
                  <button
                    type="button"
                    className="lpi-buddy-chip"
                    aria-hidden={copy || undefined}
                    tabIndex={copy ? -1 : undefined}
                    onClick={() => pick(i)}
                    key={`${prompt.ask}-${n}`}
                  >
                    <svg
                      className="lpi-buddy-chip-spark"
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      <path d="M12 2c.7 5.2 2.6 8.3 10 10-7.4 1.7-9.3 4.8-10 10-.7-5.2-2.6-8.3-10-10 7.4-1.7 9.3-4.8 10-10Z" />
                    </svg>
                    {prompt.ask}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="lpi-buddy-stage">
          <div className="lpi-buddy-window">
            <div
              className="lpi-buddy-chat"
              aria-live="polite"
              ref={chatRef}
              // The top fade shows only once something has scrolled up under it.
              onScroll={(event) =>
                event.currentTarget.classList.toggle('is-scrolled', event.currentTarget.scrollTop > 4)
              }
            >
              {/* Buddy says hello first, so the chat is never an empty panel while the first question is typed; it
                  scrolls away above as the conversation grows. */}
              <div className="lpi-buddy-reply is-hello">
                <Orb />
                <p className="lpi-buddy-bubble is-buddy">Hi, I’m Buddy. Ask me for any screen, flow or app.</p>
              </div>
              {turns.map((turn) => (
                <div className="lpi-buddy-turn" key={turn.id}>
                  <p className="lpi-buddy-bubble is-user">{turn.ask}</p>
                  {/* While Buddy works: the library Buddy's "Thinking…", its orb beside a shimmering line. Then the
                      answer, beside the same orb, and its screens. */}
                  {turn.stage === 'typing' ? (
                    <div className="lpi-buddy-reply">
                      <span className="lpi-buddy-thinking" role="status">
                        <Orb />
                        <span className="lpi-buddy-thinking-text">Thinking…</span>
                      </span>
                    </div>
                  ) : null}
                  {turn.stage === 'answer' ? (
                    <div className="lpi-buddy-reply">
                      <Orb />
                      <p className="lpi-buddy-bubble is-buddy">{turn.reply}</p>
                    </div>
                  ) : null}
                  {turn.vs ? <VersusCard vs={turn.vs} /> : null}
                  {turn.shots.length ? (
                    <div className="lpi-buddy-shots">
                      {turn.shots.map((shot, i) => {
                        const app = appById.get(shot.appId);
                        return (
                          <Link
                            href={`${INSPIRATIONS_ROUTES.screens}?screen=${encodeURIComponent(shot.id)}`}
                            className="lpi-buddy-shot"
                            key={shot.id}
                            style={{ '--i': i } as CSSProperties}
                            aria-label={app ? `${app.name} screen` : 'Open screen'}
                          >
                            <span className="lpi-buddy-shot-frame">
                              <img src={shot.src} srcSet={shot.srcSet} alt="" draggable={false} />
                              <span className="lpi-buddy-shot-open" aria-hidden="true">
                                <svg
                                  width="14"
                                  height="14"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2.4"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                >
                                  <path d="M7 17 17 7" />
                                  <path d="M8 7h9v9" />
                                </svg>
                              </span>
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>

            <div className="lpi-buddy-foot">
              {/* Only for show: the demo types each question here, then sends it. Nothing can be typed in it. */}
              <div className="lpi-buddy-ask" aria-hidden="true">
                <span className={`lpi-buddy-ask-text${autoText ? '' : ' is-empty'}`}>
                  {autoText || 'Ask Buddy anything…'}
                  {autoText ? <i className="lpi-buddy-ask-caret" /> : null}
                </span>
                <span className="lpi-buddy-ask-send">
                  <img src="/ASSET/Icons/Motvin/send.svg" alt="" width={20} height={20} />
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
