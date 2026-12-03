/**
 * "Skill or luck?" — the idea of my thesis, on simulated data.
 * 100 strategies, 500 trading days each; only 5 have a real edge, the other 95 are pure noise.
 * Each one is tested on its own (one-sided t-test, 5%), then all together with the Romano–Wolf step-down
 * (studentised max-t, i.i.d. bootstrap). Runs once at build time in Section.astro; the page gets only the result.
 */
export const N = 100;
export const REAL = 5;
const T = 500;
const B = 1000;
const SEED = 2027;
const ALPHA = 0.05;
const Z_ONE_SIDED = 1.645;

/** Plot box (SVG user units) and how many points each curve keeps. */
export const W = 640;
export const H = 280;
const PTS = 40;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Curve = { d: string; naive: boolean; rw: boolean; real: boolean; end: [number, number] };
export type Luck = { curves: Curve[]; zeroY: number; naive: number; naiveLucky: number; rw: number; rwLucky: number };

export function simulate(): Luck {
  const u = rng(SEED);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  // daily returns in %: σ = 1; the real ones earn 0.2 % a day on average (t ≈ 4.5 over 500 days)
  const r: Float64Array[] = [];
  for (let j = 0; j < N; j++) {
    const mu = j < REAL ? 0.2 : 0;
    const x = new Float64Array(T);
    for (let i = 0; i < T; i++) x[i] = mu + gauss();
    r.push(x);
  }
  const mean = r.map((x) => x.reduce((s, v) => s + v, 0) / T);
  const sd = r.map((x, j) => Math.sqrt(x.reduce((s, v) => s + (v - mean[j]) ** 2, 0) / (T - 1)));
  const t = mean.map((m, j) => (m / sd[j]) * Math.sqrt(T));
  const naive = t.map((v) => v > Z_ONE_SIDED);

  // bootstrap distribution of every strategy's studentised mean under its own null (centred on its sample mean)
  const tb: Float64Array[] = Array.from({ length: B }, () => new Float64Array(N));
  const idx = new Int32Array(T);
  for (let b = 0; b < B; b++) {
    for (let i = 0; i < T; i++) idx[i] = Math.floor(u() * T);
    for (let j = 0; j < N; j++) {
      const x = r[j];
      let s = 0, s2 = 0;
      for (let i = 0; i < T; i++) { const v = x[idx[i]]; s += v; s2 += v * v; }
      const m = s / T;
      const v = Math.max(1e-12, (s2 - T * m * m) / (T - 1));
      tb[b][j] = ((m - mean[j]) / Math.sqrt(v)) * Math.sqrt(T);
    }
  }
  // Romano–Wolf step-down: reject while some t beats the (1 − α) quantile of the max over the ones still standing
  const rw = new Array<boolean>(N).fill(false);
  for (;;) {
    const open = rw.map((x, j) => (x ? -1 : j)).filter((j) => j >= 0);
    const maxes = tb.map((row) => open.reduce((m, j) => Math.max(m, row[j]), -Infinity)).sort((a, b) => a - b);
    const crit = maxes[Math.ceil((1 - ALPHA) * B) - 1];
    const fresh = open.filter((j) => t[j] > crit);
    if (!fresh.length) break;
    fresh.forEach((j) => { rw[j] = true; });
  }

  // cumulative return curves, thinned to PTS points, in plot units
  const cum = r.map((x) => { let s = 0; return Array.from(x, (v) => (s += v)); });
  const lo = Math.min(0, ...cum.flat()), hi = Math.max(...cum.flat());
  const px = (i: number) => Math.round((i / (T - 1)) * W);
  const py = (v: number) => Math.round(H - ((v - lo) / (hi - lo)) * H);
  const curves = cum.map((c, j): Curve => {
    const pts = Array.from({ length: PTS }, (_, k) => Math.round((k * (T - 1)) / (PTS - 1)));
    const d = pts.map((i, k) => `${k ? 'L' : 'M'}${px(i)} ${py(c[i])}`).join('');
    return { d, naive: naive[j], rw: rw[j], real: j < REAL, end: [px(T - 1), py(c[T - 1])] };
  });
  const count = (f: (c: Curve) => boolean) => curves.filter(f).length;
  return {
    curves,
    zeroY: py(0),
    naive: count((c) => c.naive),
    naiveLucky: count((c) => c.naive && !c.real),
    rw: count((c) => c.rw),
    rwLucky: count((c) => c.rw && !c.real),
  };
}
