import { useState, type ReactNode } from 'react';
import './yb.css';

type Props = {
  lang: 'zh-tw' | 'en';
  naive: number;
  naiveLucky: number;
  rw: number;
  rwLucky: number;
  real: number;
  /** the chart itself, drawn once by Section.astro */
  children?: ReactNode;
};
type Mode = 'naive' | 'rw';

/** Skill or luck: the same 100 curves under two tests. The buttons only switch which curves are lit;
 *  the chart is static SVG, styled by the data attributes on the wrapper (yb.css). */
export default function Luck({ lang, naive, naiveLucky, rw, rwLucky, real, children }: Props) {
  const zh = lang === 'zh-tw';
  const [mode, setMode] = useState<Mode>('naive');
  const [reveal, setReveal] = useState(false);
  const missed = real - (rw - rwLucky);

  const modes: { key: Mode; label: string }[] = [
    { key: 'naive', label: zh ? '一條一條檢定' : 'Test one by one' },
    { key: 'rw', label: zh ? 'Romano-Wolf 多重檢定' : 'Romano–Wolf, all at once' },
  ];

  const headline = mode === 'naive'
    ? (zh ? <><strong>{naive}</strong> 條看起來會賺</> : <><strong>{naive}</strong> look profitable</>)
    : (zh ? <><strong>{rw}</strong> 條通過門檻</> : <><strong>{rw}</strong> pass</>);
  const sub = mode === 'naive'
    ? (zh ? '每條各自做 t 檢定，p < 0.05 就算數。' : 'A t-test for each one; p < 0.05 counts.')
    : (zh ? '門檻把「同時測了 100 條」算進去，自助法估出來。' : 'The bar accounts for testing 100 at once, set by bootstrap.');
  const answer = !reveal ? null : mode === 'naive'
    ? (zh ? <>其中 <strong>{naiveLucky}</strong> 條其實是運氣（虛線）。</> : <><strong>{naiveLucky}</strong> of them are pure luck (dashed).</>)
    : rwLucky === 0
      ? (zh ? <>全部都是真的；代價是另外 <strong>{missed}</strong> 條真的沒有過關。</> : <>All real; the price is <strong>{missed}</strong> real ones that did not make it.</>)
      : (zh ? <>其中 <strong>{rwLucky}</strong> 條是運氣。</> : <><strong>{rwLucky}</strong> of them are luck.</>);

  return (
    <div className="ybl" data-mode={mode} data-reveal={reveal ? 'on' : 'off'}>
      <div className="ybl-bar">
        <div className="ybl-modes" role="group" aria-label={zh ? '檢定方法' : 'Test'}>
          {modes.map((m) => (
            <button key={m.key} type="button" aria-pressed={mode === m.key} onClick={() => setMode(m.key)}>{m.label}</button>
          ))}
        </div>
        <button type="button" className="ybl-reveal" aria-pressed={reveal} onClick={() => setReveal((r) => !r)}>
          {zh ? `揭曉：哪 ${real} 條是真的` : `Reveal the ${real} real ones`}
        </button>
      </div>
      <div className="ybl-stat" aria-live="polite">
        <p className="ybl-big">{headline}</p>
        <p className="ybl-sub">{sub}{answer && <>{zh ? '' : ' '}{answer}</>}</p>
      </div>
      <div className="ybl-plot">{children}</div>
    </div>
  );
}
