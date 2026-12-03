/** The circuit for the lap chart: a closed Catmull–Rom curve through a few points, flattened to a polyline so the
 *  car can be placed by distance along it, on the server and in the browser alike. */
export const VIEW = { w: 1000, h: 540 };

const CTRL: [number, number][] = [
  [180, 470], [430, 485], [690, 470], [860, 432], [930, 340], [878, 258], [752, 244], [652, 188],
  [672, 104], [570, 62], [430, 88], [372, 178], [262, 204], [146, 160], [72, 256], [92, 384],
];

const SAMPLES = 24; // per segment

function build() {
  const n = CTRL.length;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const p0 = CTRL[(i - 1 + n) % n], p1 = CTRL[i], p2 = CTRL[(i + 1) % n], p3 = CTRL[(i + 2) % n];
    for (let k = 0; k < SAMPLES; k++) {
      const t = k / SAMPLES, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      pts.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  pts.push(pts[0]);
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, len, total: len[len.length - 1] };
}

const G = build();
export const LAP = G.total;
export const TRACK_D = G.pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('') + 'Z';

/** Point and heading (degrees, 0 = +x) at a fraction 0..1 of the lap. */
export function at(frac: number) {
  const s = (((frac % 1) + 1) % 1) * G.total;
  let lo = 0, hi = G.len.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (G.len[m] <= s) lo = m; else hi = m; }
  const a = G.pts[lo], b = G.pts[hi];
  const k = (s - G.len[lo]) / Math.max(1e-6, G.len[hi] - G.len[lo]);
  return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, deg: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI };
}

/** Where each stop sits on the lap: the first just past the line, the last just before it. */
export const stopFrac = (i: number, count: number) => 0.035 + (i * 0.93) / (count - 1);
