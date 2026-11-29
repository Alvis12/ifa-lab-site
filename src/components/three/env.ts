import { useEffect, useState } from 'react';

/** Clay palette (light values; 3D scenes keep one look in both themes, like a physical toy). Keys match `figure.clay`. */
export const CLAY: Record<string, string> = {
  blue: '#4f7fc4',
  up: '#e2574c',
  down: '#2e9d6e',
  sun: '#f2b544',
  pink: '#ee9aae',
  grey: '#b8c2cf',
  violet: '#9a86d6',
};
export const INK = '#1d2633';
export const DARK = '#2b3443';

/** Skip 3D on data-saver, low-memory devices and browsers without WebGL2; the CSS version stays. */
export function canRun3D() {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return false;
  if (nav.deviceMemory !== undefined && nav.deviceMemory < 4) return false;
  // R105: one test per tab (making a GL context costs ~450 ms on Windows); Base.astro may already have run it
  try { const k = sessionStorage.getItem('webgl2'); if (k) return k === '1'; } catch {}
  let gl = false;
  try { const c = document.createElement('canvas').getContext('webgl2'); gl = !!c; c?.getExtension('WEBGL_lose_context')?.loseContext(); } catch {}
  try { sessionStorage.setItem('webgl2', gl ? '1' : '0'); } catch {}
  return gl;
}

/** Run once the page-to-page view transition has finished (Base.astro sets the promise before first paint). */
export function afterReveal(fn: () => void) {
  const p = (window as Window & { __revealed?: Promise<void> }).__revealed;
  if (p) void p.then(fn); else fn();
}

export function useMedia(query: string) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const m = matchMedia(query);
    setOn(m.matches);
    const f = () => setOn(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [query]);
  return on;
}
export const usePrefersReducedMotion = () => useMedia('(prefers-reduced-motion: reduce)');

/** The page is behind the loading screen (Base.astro `gate`): build the 3D now instead of waiting for the first gesture,
    so the visitor walks in on the finished scene and never sees the static picture swap to 3D. */
export const gated = () => typeof document !== 'undefined' && document.documentElement.hasAttribute('data-gate');
