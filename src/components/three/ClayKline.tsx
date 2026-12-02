import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { coin, meow } from '@/lib/sfx';
import { afterReveal, canRun3D, gated, usePrefersReducedMotion, useMedia } from './env';

/** label = short text painted on the board; name = full area name for the hint. */
export type Bar = { key: string; label: string; name: string; count: number; href: string; clay: string };
/** One step of the timeline: works per area counted up to and including that year. */
export type Step = { label: string; counts: Record<string, number> };

type Props = {
  bars: Bar[];
  /** Cumulative counts, oldest first; the last step is "now" and matches bars[].count. */
  steps?: Step[];
  /** Short hint shown under the scene, e.g. "drag to look around". */
  hint: string;
  /** Same hint for touch screens, where there is no hover. */
  hintTouch: string;
  unit: string;
  /** Touch screens, before the scene starts: how to wake it. */
  wake?: string;
  /** UI strings for the timeline and the toys. */
  text?: { play: string; pause: string; year: string; total: string; more?: string; replay?: string; open?: string; coin: string[]; cat: string[]; mine?: { ask: string; go: string; join: string; make?: string } };
};

// three.js (~240 KB gzip) is only fetched and parsed when the scene is about to show.
// behind the loading screen, fetch the scene as soon as this island's script runs, not after the first render
const loadScene = () => import('./KlineScene');
if (gated()) void loadScene();
const KlineScene = lazy(loadScene);

/** Opening: the first time a tab shows the home page, the board grows from nothing to now on its own (~2.2 s), then the
    title gets one clay squash. Not again in that tab (sessionStorage), not with reduced motion, not on 4-core machines. */
const INTRO_KEY = 'kline-intro';
const INTRO_MS = 2200;
/** R110: how long the camera takes to fly into a clicked candle before the research page opens. */
export const DIVE_MS = 640;
function introWanted() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  if ((navigator.hardwareConcurrency ?? 8) <= 4) return false;
  try { return !sessionStorage.getItem(INTRO_KEY); } catch { return false; }
}
type Intro = 'off' | 'wait' | 'run' | 'done';

export default function ClayKline({ bars, steps = [], hint, hintTouch, unit, wake, text }: Props) {
  const touch = useMedia('(hover: none)');
  const [ok, setOk] = useState(false);
  const [visible, setVisible] = useState(true);
  const host = useRef<HTMLDivElement>(null);
  const reduce = usePrefersReducedMotion();
  const [active, setActive] = useState<Bar | null>(null);
  const last = Math.max(0, steps.length - 1);
  const [step, setStep] = useState(last);
  const [playing, setPlaying] = useState(false);
  const [say, setSay] = useState<string | null>(null);
  const sayTimer = useRef(0);
  const toyN = useRef({ coin: 0, cat: 0 });
  const [intro, setIntro] = useState<Intro>('off');
  const [armed, setArmed] = useState(false); // set once when the opening is due; the effect below must not restart with each phase
  const [count, setCount] = useState<number | null>(null); // the ticker's number while the opening counts up
  const skippedAt = useRef(-1e9);

  // Touch devices: keep the static clay picture until the first touch/key, so three.js never competes with first load on a phone CPU.
  useEffect(() => {
    let done = false;
    const wantIntro = steps.length > 1 && introWanted();
    const start = () => {
      if (done) return;
      done = true;
      const can = canRun3D();
      // the board starts empty (step -1) and the opening grows it; until then nothing else changes
      if (can && wantIntro) { setStep(-1); setIntro('wait'); setArmed(true); }
      if (can) afterReveal(() => setOk(true));
    };
    // R91: a phone that scrolled the board into view hydrated it, so the opening starts now (it used to wait for a
    // second touch, and a visitor who stopped after one swipe saw only the still picture)
    // R109 (blind jury): touch screens never load three.js during page load (TTI 5.6 s); the poster shows the board.
    // The first scroll or touch builds the live board and, on a first visit, the opening plays by itself (on phones the
    // board is already on screen at load, so waiting for it to scroll in was the same as loading it at once)
    if (matchMedia('(hover: none)').matches) {
      const evs = ['pointerdown', 'touchstart', 'keydown', 'wheel', 'scroll'] as const;
      const go = () => { evs.forEach((e) => removeEventListener(e, go)); start(); };
      evs.forEach((e) => addEventListener(e, go, { passive: true }));
      return () => evs.forEach((e) => removeEventListener(e, go));
    }
    if (gated() || wantIntro) { start(); return; }
    // Desktop: the first mouse move, scroll or key builds it (the entrance plays as a reveal); otherwise after 6 s,
    // so parsing three.js never lands inside page load.
    const evs = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'scroll'] as const;
    const go = () => { evs.forEach((e) => removeEventListener(e, go)); clearTimeout(timer); start(); };
    // a tab's first home page without the loading screen builds it soon after load, so the opening still plays
    const timer = setTimeout(go, wantIntro ? 1200 : 6000);
    evs.forEach((e) => addEventListener(e, go, { passive: true }));
    return () => { clearTimeout(timer); evs.forEach((e) => removeEventListener(e, go)); };
  }, []);
  useEffect(() => {
    if (!host.current) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting));
    io.observe(host.current);
    return () => io.disconnect();
  }, [ok]);

  // Opening: waits until the scene has drawn, the loading screen is gone and the board is at least half on screen
  // (on phones that means scrolled to), then runs once. A click, key or scroll lands it on "now" at once.
  useEffect(() => {
    if (!ok || !armed || !host.current) return;
    const el = host.current, box = el.closest('[data-kline]') ?? el, root = document.documentElement;
    let seen = 0, raf = 0, ended = false;
    // R92: on a touch screen the board must be mostly in view (a tall phone shows ~70 % of it at the bottom of the first
    // screen, and it played there before any scroll, half out of sight)
    // R94: but one swipe that leaves 72 % in view must start it: once the visitor has scrolled, 60 % is enough
    const touch = matchMedia('(hover: none)').matches;
    const need = () => (!touch ? 0.5 : scrollY > 0 ? 0.6 : 0.75);
    // frame meter while waiting: a machine already drawing the scene under 25 fps gets the finished board, no opening
    const gaps: number[] = [];
    let meter = 0, mPrev = 0;
    const measure = (now: number) => { if (mPrev) gaps.push(now - mPrev); if (gaps.length > 12) gaps.shift(); mPrev = now; meter = requestAnimationFrame(measure); };
    meter = requestAnimationFrame(measure);
    const tot = (i: number) => (i < 0 ? 0 : Object.values(steps[i].counts).reduce((n, c) => n + c, 0));
    const N = steps.length;
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchmove', 'scroll'] as const;
    let below = false; // the board was off the first screen: scrolling is how the visitor got here, so only scrolling away ends it
    const finish = (played: boolean) => {
      if (ended) return;
      ended = true;
      cancelAnimationFrame(raf); cancelAnimationFrame(meter);
      evs.forEach((e) => removeEventListener(e, onInput, true));
      if (!played) skippedAt.current = performance.now();
      // given up midway (a slow machine): the finished board fades in rather than jumping (R91)
      if (!played && raf) box.animate?.([{ opacity: 0.35 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
      setStep(last); setCount(null); setIntro('done');
      if (played) dispatchEvent(new CustomEvent('kline:landed'));
    };
    let runAt = 0;
    const onInput = (e: Event) => {
      // R96: the swipe that brought the board into view is still scrolling when the opening starts (English started at
      // ~500 ms, mid-gesture, and its tail ended the run at 31 ms): only a new press or key in the first 800 ms counts
      if (runAt && e.type !== 'pointerdown' && e.type !== 'keydown' && performance.now() - runAt < 800) return;
      if (below && e.type !== 'pointerdown' && e.type !== 'keydown') {
        const r = el.getBoundingClientRect();
        if (r.bottom > innerHeight * 0.25 && r.top < innerHeight * 0.75) return;
      }
      finish(false);
    };
    const run = () => {
      try { sessionStorage.setItem(INTRO_KEY, '1'); } catch {}
      cancelAnimationFrame(meter);
      // R91: the slow 10 % of frames, not the median (an idle scene draws fast even on a busy CPU)
      const sorted = [...gaps].sort((a, b) => a - b);
      if (sorted.length >= 6 && sorted[Math.floor(sorted.length * 0.9)] > 34) return finish(false);
      below = el.getBoundingClientRect().top + scrollY > innerHeight * 0.6;
      evs.forEach((e) => addEventListener(e, onInput, { capture: true, passive: true }));
      setIntro('run');
      const t0 = performance.now();
      runAt = t0;
      let prev = t0, slow = 0, k = -2, n = -1;
      const tick = (now: number) => {
        // a machine that cannot keep up (two frames over 100 ms) gets the finished board instead of a stutter
        // R95: not in the first 300 ms, when a fresh browser is still compiling shaders (2 of 10 cold starts ended at 74 ms)
        if (now - t0 > 300 && now - prev > 100 && ++slow >= 2) return finish(false);
        prev = now;
        const t = (now - t0) / INTRO_MS;
        if (t >= 1) return finish(true);
        // one equal slot per year; the number counts up inside the slot while that year's candles grow
        const i = Math.min(N - 1, Math.floor(t * N)), f = t * N - i;
        if (i !== k) { k = i; setStep(i); }
        const m = Math.round(tot(i - 1) + (tot(i) - tot(i - 1)) * (1 - (1 - f) ** 3));
        if (m !== n) { n = m; setCount(m); }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };
    const check = () => {
      if (ended || raf || !box.hasAttribute('data-live') || root.hasAttribute('data-gate') || document.visibilityState !== 'visible' || seen < need()) return;
      raf = -1; // started
      run();
    };
    const io = new IntersectionObserver(([e]) => { seen = e.intersectionRatio; check(); }, { threshold: [0, 0.5, 0.6, 0.75, 1] });
    io.observe(el);
    const mo = new MutationObserver(check);
    mo.observe(root, { attributes: true, attributeFilter: ['data-gate'] });
    mo.observe(box, { attributes: true, attributeFilter: ['data-live'] });
    document.addEventListener('visibilitychange', check);
    return () => {
      io.disconnect(); mo.disconnect(); document.removeEventListener('visibilitychange', check);
      cancelAnimationFrame(meter);
      if (!ended) { ended = true; cancelAnimationFrame(raf); evs.forEach((e) => removeEventListener(e, onInput, true)); }
    };
  }, [ok, armed, steps, last]);

  // Play: one year every 700 ms from the first step to now. Starting at "now" rewinds first.
  useEffect(() => {
    if (!playing) return;
    if (step >= last) { setPlaying(false); return; }
    const id = setTimeout(() => setStep((s) => Math.min(last, s + 1)), reduce ? 250 : 700);
    return () => clearTimeout(id);
  }, [playing, step, last, reduce]);
  const togglePlay = () => {
    // the press that just ended the opening is not also a press of play
    if (performance.now() - skippedAt.current < 600) return;
    if (playing) { setPlaying(false); return; }
    if (step >= last) setStep(0);
    setPlaying(true);
  };

  const shown = useMemo(
    () => (steps.length ? bars.map((b) => ({ ...b, count: steps[step]?.counts[b.key] ?? 0 })) : bars),
    [bars, steps, step],
  );
  const total = shown.reduce((n, b) => n + b.count, 0);
  const atNow = step >= last;
  // what this step added, biggest first: the cat goes to look at the first; the caption names up to two
  const grown = useMemo(() => {
    if (!steps.length || step < 0) return [];
    // step 0 grows from an empty board (the opening names what the first year added)
    const prev = steps[step - 1]?.counts ?? {}, cur = steps[step].counts;
    return bars.map((bar) => ({ bar, n: (cur[bar.key] ?? 0) - (prev[bar.key] ?? 0) })).filter((g) => g.n > 0).sort((a, b) => b.n - a.n);
  }, [bars, steps, step]);
  const grew = grown[0] ?? null;
  const named = grown.slice(0, 2);
  const added = steps.length && step >= 0 ? total - bars.reduce((n, b) => n + (steps[step - 1]?.counts[b.key] ?? 0), 0) : 0;
  const busy = playing || intro === 'run';
  const at = steps[Math.max(0, step)];

  // R110: the research page for the candle under the pointer renders in the background, so the dive lands on a ready page
  const warm = useRef(new Set<string>());
  useEffect(() => {
    if (!active || warm.current.has(active.href) || !HTMLScriptElement.supports?.('speculationrules')) return;
    warm.current.add(active.href);
    const s = document.createElement('script');
    s.type = 'speculationrules';
    s.textContent = JSON.stringify({ prerender: [{ urls: [active.href] }] });
    document.head.append(s);
  }, [active]);

  // R110 dive: the camera flies into the candle (KlineScene), its colour floods the screen from the candle outwards, then
  // the research page opens with that area picked; the colour squeezes into the area's chip (Base.astro, vt-dive)
  const onDive = (bar: Bar, at: { x: number; y: number }) => {
    const el = host.current;
    if (!el || reduce) { location.href = bar.href; return; }
    const flood = document.createElement('div');
    flood.className = 'kline-dive';
    flood.style.backgroundColor = `var(--clay-${bar.clay}, var(--clay-grey))`;
    el.dataset.diving = '';
    const r = el.getBoundingClientRect();
    const c = `${(r.left + at.x * r.width).toFixed(0)}px ${(r.top + at.y * r.height).toFixed(0)}px`;
    // jury 10: the colour is lit from the candle like clay (not a flat fill), and the menu stays on top of it
    flood.style.setProperty('--at', c);
    // jury 19: the screen of one colour held still for most of a second while the page opened; the area's name rises in it
    const word = document.createElement('span');
    word.textContent = bar.name;
    flood.append(word);
    document.body.append(flood);
    word.animate([{ opacity: 0, transform: 'translateY(16px) scale(0.96)' }, { opacity: 1, transform: 'none' }],
      { duration: 360, delay: DIVE_MS * 0.8, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'both' });
    document.documentElement.classList.add('kline-diving');
    // jury 21: the zooming board was cut square by the canvas rect before the colour covered it; its edges now dissolve
    // outward from the candle instead (global.css, --dive-m), and the colour starts growing a little sooner
    const stage = el.firstElementChild as HTMLElement | null;
    if (stage) {
      stage.style.setProperty('--dive-at', `${(at.x * 100).toFixed(1)}% ${(at.y * 100).toFixed(1)}%`);
      stage.animate([{ '--dive-m': '100%' }, { '--dive-m': '0%' }] as Keyframe[],
        { duration: DIVE_MS * 0.55, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'both' });
    }
    // jury 13 had cut the flood to a lump 42 % of the screen wide; the owner (12/02) wants the dive back: the colour grows
    // from the candle until it fills the screen (the research page is prerendered on hover, so it no longer waits on a load)
    const px = r.left + at.x * r.width, py = r.top + at.y * r.height;
    const R = Math.ceil(Math.hypot(Math.max(px, innerWidth - px), Math.max(py, innerHeight - py)));
    flood.animate([{ clipPath: `circle(0px at ${c})` }, { clipPath: `circle(${R}px at ${c})` }],
      { duration: DIVE_MS * 0.62, delay: DIVE_MS * 0.33, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'both' });
    setTimeout(() => { flood.dataset.vtDive = bar.href; location.href = bar.href; }, DIVE_MS);
  };
  // coming back from the back-forward cache: the screen is the board again, not the colour it dived into
  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      document.querySelectorAll('.kline-dive').forEach((n) => n.remove());
      document.documentElement.classList.remove('kline-diving');
      if (host.current) delete host.current.dataset.diving;
    };
    addEventListener('pageshow', back);
    return () => removeEventListener('pageshow', back);
  }, []);

  // R110 knead: the visitor pulled a candle of their own out of the board; they pick its area, and it can come along to
  // the join page's "your brick"
  const [mine, setMine] = useState(false);
  const [mineKey, setMineKey] = useState<string | null>(null);
  const onMine = (made: boolean) => { setMine(made); if (!made) setMineKey(null); };
  const mineBar = bars.find((b) => b.key === mineKey) ?? null;
  // jury 14: the keyboard way in (Tab reaches a button that shows on focus); focus then moves on to the area choices
  const [kneadReq, setKneadReq] = useState(0);
  const byKey = useRef(false);
  useEffect(() => {
    if (!mine) return;
    if (byKey.current) { byKey.current = false; host.current?.querySelector<HTMLButtonElement>('.kline-mine-areas button')?.focus(); }
    // jury 15: after a mouse knead focus stayed on <main>; the panel takes it quietly (no ring), so the next Tab lands on the areas
    else host.current?.querySelector<HTMLElement>('.kline-mine')?.focus({ preventScroll: true });
  }, [mine]);

  const onToy = (what: 'coin' | 'cat') => {
    (what === 'coin' ? coin : meow)();
    const lines = text?.[what] ?? [];
    if (!lines.length) return;
    setSay(lines[toyN.current[what]++ % lines.length]);
    clearTimeout(sayTimer.current);
    sayTimer.current = window.setTimeout(() => setSay(null), 3200);
  };

  // Always render the host div: client:visible needs an element to observe, or it never hydrates.
  if (!ok) return <div ref={host} className="kline-canvas" aria-hidden="true">{touch && wake && <span className="kline-hint">{wake}</span>}</div>;
  const activeNow = active ? shown.find((b) => b.key === active.key) ?? active : null;
  return (
    <div ref={host} className="kline-canvas" data-intro={intro} data-busy={busy ? '' : undefined}>
      <div aria-hidden="true" style={{ position: 'absolute', inset: 0 }}>
        <Suspense fallback={null}>
          <KlineScene bars={shown} visible={visible} reduce={reduce} active={active} onHover={setActive} onDive={onDive} mineClay={mineBar?.clay ?? null} onMine={onMine} kneadReq={kneadReq} onToy={onToy} lookAt={!atNow && grew ? grew.bar.key : null} unit={unit} />
        </Suspense>
      </div>
      {steps.length > 1 && text && (
        <div className="kline-time" role="group" aria-label={text.year}>
          <button type="button" className="kline-play" onClick={togglePlay} aria-label={busy ? text.pause : text.play} aria-pressed={busy}>
            {busy
              ? <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="2" width="3.5" height="12" rx="1.2" /><rect x="9.5" y="2" width="3.5" height="12" rx="1.2" /></svg>
              : <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11a1 1 0 0 0 1.5.86l9-5.5a1 1 0 0 0 0-1.72l-9-5.5A1 1 0 0 0 4 2.5Z" /></svg>}
          </button>
          <span className="kline-year">
            <b>{at?.label}</b>
            <small><span className="kline-n">{count ?? total}</span> {text.total}{text.replay ? <span className="nw" style={{ display: 'block', visibility: atNow && !playing ? 'visible' : 'hidden' }}>{text.replay.replace('{y}', steps[0].label)}</span> : null}</small>
          </span>
          <input
            type="range" min={0} max={last} step={1} value={Math.max(0, step)}
            aria-label={text.year} aria-valuetext={`${at?.label}, ${total} ${text.total}`}
            onChange={(e) => { setPlaying(false); setStep(+e.currentTarget.value); }}
          />
        </div>
      )}
      {!mine && text?.mine?.make && (
        <button type="button" className="kline-knead" onClick={() => { byKey.current = true; setKneadReq((n) => n + 1); }}>{text.mine.make}</button>
      )}
      {mine && text?.mine && (
        <div className="kline-mine" role="group" aria-label={text.mine.ask} tabIndex={-1}>
          <p>{text.mine.ask}</p>
          <div className="kline-mine-areas">
            {bars.map((b) => (
              <button key={b.key} type="button" aria-pressed={mineKey === b.key} style={{ ['--c' as string]: `var(--clay-${b.clay})` }} onClick={() => setMineKey(b.key)}>{b.name}</button>
            ))}
            {mineBar && <a className="kline-mine-go" href={`${text.mine.join}?area=${encodeURIComponent(mineBar.key)}#yours-h`}>{text.mine.go} →</a>}
          </div>
        </div>
      )}
      {/* the hovered candle already wears its own 3D label: the capsule then only speaks to screen readers */}
      <span className="kline-hint" aria-live="polite" data-sr={!say && activeNow ? '' : undefined}>
        {say ? say
          : activeNow ? (text?.open ? <><b>{activeNow.name}</b> · {text.open}</> : <><b>{activeNow.name}</b> · {activeNow.count} {unit}</>)
          : !atNow && grew ? <><b>{at.label}</b>{named.map((g) => ` · ${g.bar.name} +${g.n}`).join('')}{added > named.reduce((n, g) => n + g.n, 0) ? ` · ${text?.more ?? '+'}${added - named.reduce((n, g) => n + g.n, 0)}` : ''}</>
          : touch ? hintTouch : hint}
      </span>
    </div>
  );
}
