import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { afterReveal, canRun3D, gated, usePrefersReducedMotion, useMedia } from './env';
import type { ShelfMember, ShelfRow } from './ShelfScene';

type Props = {
  rows: ShelfRow[];
  /** Mouse: "hover a figure, click to open". */
  hint: string;
  /** Touch: "tap a figure, tap again to open". */
  hintTouch: string;
  /** Shown after a figure's name, e.g. "click to open". */
  open: string;
  openTouch: string;
};

// behind the loading screen, fetch the scene as soon as this island's script runs, not after the first render
const loadScene = () => import('./ShelfScene');
if (gated()) void loadScene();
const ShelfScene = lazy(loadScene);

/** The members cabinet in 3D. The CSS cabinet underneath is the fallback and stays until this draws.
    Mouse: hover picks a figure, click opens the profile. Touch: the first tap picks, the second opens. */
export default function ClayShelf({ rows, hint, hintTouch, open, openTouch }: Props) {
  const touch = useMedia('(hover: none)');
  const reduce = usePrefersReducedMotion();
  const [ok, setOk] = useState(false);
  const [visible, setVisible] = useState(true);
  const [active, setActive] = useState<ShelfMember | null>(null);
  const host = useRef<HTMLDivElement>(null);

  // Same start rule as the home board: never during page load. Desktop: first pointer move / scroll / key, or after 3 s.
  // Touch: the first touch, so a phone CPU never parses three.js unasked.
  useEffect(() => {
    let done = false;
    const start = () => { if (!done) { done = true; if (canRun3D()) afterReveal(() => setOk(true)); } };
    if (gated()) { start(); return; }
    const evs = (matchMedia('(hover: none)').matches
      ? ['pointerdown', 'touchstart', 'keydown']
      : ['pointermove', 'pointerdown', 'keydown', 'wheel', 'scroll']) as string[];
    const go = () => { evs.forEach((e) => removeEventListener(e, go)); clearTimeout(timer); start(); };
    const timer = matchMedia('(hover: none)').matches ? 0 : window.setTimeout(go, 3000);
    evs.forEach((e) => addEventListener(e, go, { passive: true }));
    return () => { clearTimeout(timer); evs.forEach((e) => removeEventListener(e, go)); };
  }, []);
  useEffect(() => {
    if (!host.current) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting));
    io.observe(host.current);
    return () => io.disconnect();
  }, [ok]);

  // the member's card further down lights up too, so the cabinet and the list point at the same person
  useEffect(() => {
    document.querySelectorAll('[data-member].lit').forEach((e) => e.classList.remove('lit'));
    if (active) document.querySelectorAll(`[data-member="${active.id}"]`).forEach((e) => e.classList.add('lit')); // card and roster name
  }, [active]);

  const onHover = (m: ShelfMember | null) => { if (!touch) setActive(m); };
  // jury 14: the page change had nothing shared between the cabinet and the profile. Where the figure was pressed, an
  // invisible figure-sized anchor is left for Base.astro's pageswap, so the profile's face grows out of that spot.
  const at = useRef<{ x: number; y: number } | null>(null);
  const onPick = (m: ShelfMember) => {
    if (touch && active?.id !== m.id) { setActive(m); return; }
    const box = host.current, p = at.current;
    if (box && p) {
      const r = box.getBoundingClientRect();
      const s = document.createElement('span');
      s.dataset.vtFaceGo = m.href;
      s.style.cssText = `position:absolute;left:${p.x - r.left - 36}px;top:${p.y - r.top - 44}px;width:72px;height:88px;opacity:0;pointer-events:none`;
      box.append(s);
      addEventListener('pageshow', () => s.remove(), { once: true });
    }
    window.location.assign(m.href);
  };

  if (!ok) return <div ref={host} className="shelf-canvas" aria-hidden="true" />;
  return (
    <div ref={host} className="shelf-canvas" aria-hidden="true" onPointerDown={(e) => { at.current = { x: e.clientX, y: e.clientY }; }}>
      <div style={{ position: 'absolute', inset: 0 }}>
        <Suspense fallback={null}>
          <ShelfScene rows={rows} visible={visible} reduce={reduce} active={active} onHover={onHover} onPick={onPick} />
        </Suspense>
      </div>
      <span className="shelf-hint">
        {active ? <><b>{active.name}</b> · <span className="nw">{active.sub}</span>{(touch ? openTouch : open) && <><br />{touch ? openTouch : open}</>}</> : touch ? hintTouch : hint}
      </span>
    </div>
  );
}
