import { useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '@/components/three/util';
import { STOPS } from './data';
import { TRACK_D, VIEW, at, stopFrac } from './track-path';
import './yb.css';

type Props = { lang: 'zh-tw' | 'en' };
const LAST_DONE = STOPS.findLastIndex((s) => !s.next);
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

/** Car 12 on a lap chart: pick a corner (in the list, or on the track) and the car drives there, always forward.
 *  The list is the accessible way in; the drawing is decoration. */
export default function Track({ lang }: Props) {
  const zh = lang === 'zh-tw';
  const pick = (b: { zh: string; en: string }) => (zh ? b.zh : b.en);
  const reduce = usePrefersReducedMotion();
  const [sel, setSel] = useState(LAST_DONE);
  const car = useRef<SVGGElement>(null);
  const pos = useRef(stopFrac(LAST_DONE, STOPS.length));
  const raf = useRef(0);

  const place = (f: number) => {
    const p = at(f);
    car.current?.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${p.deg.toFixed(1)})`);
  };

  useEffect(() => {
    const to = stopFrac(sel, STOPS.length);
    cancelAnimationFrame(raf.current);
    const from = pos.current;
    const dist = (((to - from) % 1) + 1) % 1;
    if (reduce || dist < 1e-4) { pos.current = to; place(to); return; }
    const dur = 450 + dist * 2400;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / dur);
      pos.current = from + dist * ease(k);
      place(pos.current);
      if (k < 1) raf.current = requestAnimationFrame(step);
      else pos.current = to;
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [sel, reduce]);

  const start = at(0);
  const first = at(stopFrac(LAST_DONE, STOPS.length));
  const s = STOPS[sel];

  return (
    <div className="ybt">
      <div className="ybt-stage">
        <svg viewBox={`0 0 ${VIEW.w} ${VIEW.h}`} aria-hidden="true">
          <path className="ybt-kerb-w" d={TRACK_D} />
          <path className="ybt-kerb" d={TRACK_D} />
          <path className="ybt-road" d={TRACK_D} />
          <path className="ybt-mid" d={TRACK_D} />
          {/* start / finish line: two rows of squares across the road */}
          <g transform={`translate(${start.x} ${start.y}) rotate(${start.deg})`}>
            {Array.from({ length: 12 }, (_, i) => (
              <rect key={i} className={(i + Math.floor(i / 6)) % 2 ? 'ybt-chk-a' : 'ybt-chk-b'} x={(Math.floor(i / 6) - 1) * 7} y={-21 + (i % 6) * 7} width="7" height="7" />
            ))}
          </g>
          {STOPS.map((st, i) => {
            const p = at(stopFrac(i, STOPS.length));
            // markers sit just off the road, on the outside of the curve's normal
            const n = ((p.deg - 90) * Math.PI) / 180;
            const x = p.x + Math.cos(n) * 46, y = p.y + Math.sin(n) * 46;
            return (
              <g key={i} className={`ybt-pin${i === sel ? ' on' : ''}${i <= LAST_DONE ? ' done' : ''}${st.next ? ' next' : ''}`} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} onClick={() => setSel(i)}>
                <circle r="22" />
                <text y="1">{i + 1}</text>
              </g>
            );
          })}
          <g ref={car} className="ybt-car" transform={`translate(${first.x.toFixed(1)} ${first.y.toFixed(1)}) rotate(${first.deg.toFixed(1)})`}>
            <rect className="ybt-tyre" x="-17" y="-15" width="11" height="6" rx="2" />
            <rect className="ybt-tyre" x="-17" y="9" width="11" height="6" rx="2" />
            <rect className="ybt-tyre" x="9" y="-15" width="11" height="6" rx="2" />
            <rect className="ybt-tyre" x="9" y="9" width="11" height="6" rx="2" />
            <rect className="ybt-body" x="-24" y="-11" width="50" height="22" rx="9" />
            <rect className="ybt-stripe" x="-24" y="-3" width="50" height="6" />
            <rect className="ybt-glass" x="-6" y="-7" width="14" height="14" rx="5" />
            <rect className="ybt-wing" x="-29" y="-14" width="6" height="28" rx="2" />
          </g>
        </svg>
      </div>
      <div className="ybt-side">
        <div className="ybt-card" aria-live="polite">
          <p className="ybt-when">{s.when}{s.next ? (zh ? '・預計' : ' · planned') : ''}</p>
          <h3>{pick(s.title)}</h3>
          <p className="ybt-text">{pick(s.text)}</p>
        </div>
        <ol className="ybt-list">
          {STOPS.map((st, i) => (
            <li key={i}>
              <button type="button" aria-current={i === sel ? 'step' : undefined} className={st.next ? 'next' : undefined} onClick={() => setSel(i)}>
                <span className="ybt-n" aria-hidden="true">{i + 1}</span>
                <span className="ybt-y">{st.when}</span>
                <span className="ybt-t">{pick(st.title)}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
