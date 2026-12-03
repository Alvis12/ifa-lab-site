import { useFrame } from '@react-three/fiber';
import { lazy, Suspense, useMemo, useRef } from 'react';
import { CanvasTexture, ExtrudeGeometry, Path, Shape, SRGBColorSpace, Vector2, type Group, type Mesh } from 'three';
import { DARK, INK } from './env';

/** The clay member figure's parts, shared by the single figure (ClayBuddy) and the members shelf (ShelfScene). */
export type Accessory = 'none' | 'cat' | 'phones' | 'glasses' | 'guitar';

// Body: a gumdrop (squashed sphere). Face sits on its front surface.
export const BODY_Y = 1.05;
export const R: [number, number, number] = [1, 1.15, 0.92];
/** z on the body's front surface for a given x, y, nudged out a little so decals do not sink in. */
export const surfaceZ = (x: number, y: number) => R[2] * Math.sqrt(Math.max(0, 1 - (x / R[0]) ** 2 - ((y - BODY_Y) / R[1]) ** 2)) - 0.02;

export function Face({ placeholder, reduce }: { placeholder: boolean; reduce: boolean }) {
  const eyes = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (!eyes.current || placeholder || reduce) return;
    // blink for ~130ms every 3.6s
    const t = clock.getElapsedTime() % 3.6;
    eyes.current.scale.y = t < 0.13 ? 0.15 : 1;
  });
  const eyeY = 1.27;
  return (
    <group>
      <group ref={eyes} position={[0, eyeY, 0]}>
        {[-0.32, 0.32].map((x) => (
          <mesh key={x} position={[x, 0, surfaceZ(x, eyeY)]} scale={placeholder ? [1.3, 0.25, 0.5] : [1, 1.25, 0.55]}>
            <sphereGeometry args={[0.1, 20, 14]} />
            <meshStandardMaterial color={INK} roughness={0.45} />
          </mesh>
        ))}
      </group>
      {!placeholder && [-0.56, 0.56].map((x) => (
        <mesh key={x} position={[x, 1.02, surfaceZ(x, 1.02)]} rotation={[0, x * 0.9, 0]} scale={[1, 0.6, 0.35]}>
          <sphereGeometry args={[0.13, 20, 14]} />
          <meshStandardMaterial color="#ff8ea0" roughness={0.9} transparent opacity={0.75} />
        </mesh>
      ))}
    </group>
  );
}

export function Accessory({ kind, body }: { kind: Accessory; body: string }) {
  const dark = <meshStandardMaterial color={DARK} roughness={0.7} />;
  if (kind === 'cat') {
    return (
      <>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * 0.5, 2.08, 0]} rotation={[0, 0, -s * 0.35]} castShadow>
            <coneGeometry args={[0.28, 0.5, 24]} />
            <meshStandardMaterial color={body} roughness={0.85} />
          </mesh>
        ))}
      </>
    );
  }
  if (kind === 'phones') {
    return (
      <>
        <mesh position={[0, BODY_Y + 0.12, 0]} castShadow>
          <torusGeometry args={[1.08, 0.08, 12, 40, Math.PI]} />
          {dark}
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * 1.02, BODY_Y + 0.05, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.3, 0.3, 0.22, 28]} />
            {dark}
          </mesh>
        ))}
      </>
    );
  }
  if (kind === 'glasses') {
    const y = 1.27;
    return (
      <group>
        {[-0.32, 0.32].map((x) => (
          <mesh key={x} position={[x, y, surfaceZ(x, y) + 0.07]}>
            <torusGeometry args={[0.2, 0.035, 10, 32]} />
            {dark}
          </mesh>
        ))}
        <mesh position={[0, y + 0.02, surfaceZ(0, y) + 0.08]} rotation={[0, 0, Math.PI / 2]}>
          <capsuleGeometry args={[0.025, 0.18, 4, 8]} />
          {dark}
        </mesh>
      </group>
    );
  }
  if (kind === 'guitar') {
    const wood = <meshStandardMaterial color="#c2552d" roughness={0.6} />;
    return (
      <group position={[0.95, 0.55, 0.55]} rotation={[0.2, -0.5, -0.55]}>
        <mesh scale={[1, 1, 0.45]} castShadow><sphereGeometry args={[0.34, 28, 20]} />{wood}</mesh>
        <mesh position={[0, 0.38, 0]} scale={[1, 1, 0.45]} castShadow><sphereGeometry args={[0.25, 28, 20]} />{wood}</mesh>
        <mesh position={[0, 0.05, 0.16]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.09, 0.09, 0.02, 24]} /><meshStandardMaterial color="#3b2014" /></mesh>
        <mesh position={[0, 1.0, 0]} castShadow><boxGeometry args={[0.1, 0.9, 0.07]} /><meshStandardMaterial color="#6b3a1f" roughness={0.7} /></mesh>
      </group>
    );
  }
  return null;
}


export type Model = 'og-matcha' | 'prof' | 'wei-hua' | 'yu-bin';

/** Prof. Chiu (the advisor), shaped after the faculty-page photo: the gumdrop in skin clay, a blue-grey polo with a
    dark undershirt at the collar, thick dark wavy hair, heavy brows and thin dark rectangular glasses. Same footprint
    as the gumdrop, so it stands in the same scenes. */
export const PROF = { skin: '#efc6a0', shirt: '#5b6e86', hair: '#22242b' };
// gumdrop outline at height y (x radius), used to wrap the shirt
const bodyX = (y: number) => R[0] * Math.sqrt(Math.max(0, 1 - ((y - BODY_Y) / R[1]) ** 2));
const SHIRT_TOP = 0.74;
// tufts of hair: [x, y, z, size]; they sit on the cap and make the outline wavy
const TUFTS: [number, number, number, number][] = [
  [-0.62, 1.86, 0.1, 0.3], [-0.25, 2.04, 0.15, 0.32], [0.18, 2.08, 0.15, 0.33], [0.55, 1.93, 0.1, 0.3],
  [-0.84, 1.6, -0.15, 0.24], [0.86, 1.64, -0.15, 0.24], [-0.42, 1.8, 0.45, 0.22], [0.06, 1.86, 0.52, 0.24], [0.45, 1.8, 0.42, 0.21],
];
function frameGeo(w: number, h: number, r: number, t: number) {
  const rect = (p: Shape | Path, w: number, h: number, r: number) => {
    p.moveTo(-w / 2 + r, -h / 2); p.lineTo(w / 2 - r, -h / 2); p.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
    p.lineTo(w / 2, h / 2 - r); p.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); p.lineTo(-w / 2 + r, h / 2);
    p.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); p.lineTo(-w / 2, -h / 2 + r); p.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  };
  const outer = new Shape(); rect(outer, w, h, r);
  const hole = new Path(); rect(hole, w - 2 * t, h - 2 * t, Math.max(0.01, r - t)); outer.holes.push(hole);
  return new ExtrudeGeometry(outer, { depth: 0.03, bevelEnabled: false, curveSegments: 6 });
}
export function Professor({ reduce }: { reduce: boolean }) {
  const shirt = useMemo(() => {
    const pts: Vector2[] = [new Vector2(0, 0)];
    for (let i = 0; i <= 14; i++) { const y = (SHIRT_TOP * i) / 14; pts.push(new Vector2(bodyX(y) * 1.025 + 0.002, y)); }
    return pts;
  }, []);
  const lens = useMemo(() => frameGeo(0.4, 0.27, 0.07, 0.035), []);
  const clay = (c: string, rough = 0.88) => <meshStandardMaterial color={c} roughness={rough} />;
  const eyeY = 1.27;
  const cap = [R[0] * 1.05, R[1] * 1.04, R[2] * 1.06] as [number, number, number];
  return (
    <group>
      <mesh position={[0, BODY_Y, 0]} scale={R} castShadow><sphereGeometry args={[1, 48, 36]} />{clay(PROF.skin)}</mesh>
      {/* ears */}
      {[-1, 1].map((s) => <mesh key={s} position={[s * 0.98, 1.24, -0.05]} scale={[0.5, 1, 0.8]} castShadow><sphereGeometry args={[0.16, 16, 12]} />{clay(PROF.skin)}</mesh>)}
      {/* shirt: the lower body wrapped a hair wider, a rolled neckline, the collar flaps and the dark undershirt */}
      <mesh scale={[1, 1, R[2] / R[0]]} castShadow><latheGeometry args={[shirt, 48]} />{clay(PROF.shirt)}</mesh>
      <mesh position={[0, SHIRT_TOP, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, R[2] / R[0], 1]}><torusGeometry args={[bodyX(SHIRT_TOP) * 1.02, 0.045, 10, 48]} />{clay(PROF.shirt)}</mesh>
      <mesh position={[0, SHIRT_TOP - 0.02, surfaceZ(0, SHIRT_TOP) + 0.03]} rotation={[0.2, 0, Math.PI]} scale={[1, 1, 0.25]}><coneGeometry args={[0.2, 0.3, 3]} />{clay(PROF.hair)}</mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.3, SHIRT_TOP - 0.06, surfaceZ(s * 0.3, SHIRT_TOP) + 0.05]} rotation={[0.35, s * 0.4, Math.PI + s * 0.22]} scale={[1.15, 1, 0.14]} castShadow>
          <coneGeometry args={[0.17, 0.3, 3]} />{clay(PROF.shirt, 0.8)}
        </mesh>
      ))}
      {/* placket buttons */}
      {[0.5, 0.36].map((y) => <mesh key={y} position={[0, y, surfaceZ(0, y) + 0.04]} scale={[1, 1, 0.5]}><sphereGeometry args={[0.035, 12, 8]} />{clay('#d9dde3', 0.6)}</mesh>)}
      {/* hair: a cap over the crown, then tufts for the waves */}
      <mesh position={[0, BODY_Y + 0.02, -0.03]} scale={cap} castShadow>
        <sphereGeometry args={[1, 40, 20, 0, Math.PI * 2, 0, 0.95]} />{clay(PROF.hair, 0.95)}
      </mesh>
      {TUFTS.map(([x, y, z, r], i) => (
        <mesh key={i} position={[x, y, z]} castShadow><sphereGeometry args={[r, 18, 14]} />{clay(PROF.hair, 0.95)}</mesh>
      ))}
      {/* brows, then the gumdrop face, then the glasses in front of the eyes */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.31, 1.47, surfaceZ(s * 0.31, 1.47) + 0.02]} rotation={[0, s * 0.3, s * -0.08 + Math.PI / 2]}>
          <capsuleGeometry args={[0.035, 0.2, 4, 8]} />{clay(PROF.hair)}
        </mesh>
      ))}
      <Face placeholder={false} reduce={reduce} />
      {[-1, 1].map((s) => (
        <mesh key={s} geometry={lens} position={[s * 0.3, eyeY, surfaceZ(s * 0.3, eyeY) + 0.05]} rotation={[0, s * 0.32, 0]}><meshStandardMaterial color={DARK} roughness={0.5} /></mesh>
      ))}
      <mesh position={[0, eyeY + 0.03, surfaceZ(0, eyeY) + 0.07]} rotation={[0, 0, Math.PI / 2]}><capsuleGeometry args={[0.018, 0.16, 4, 8]} /><meshStandardMaterial color={DARK} roughness={0.5} /></mesh>
      {/* a small, calm smile */}
      <mesh position={[0, 1.04, surfaceZ(0, 1.04) + 0.01]} rotation={[0, 0, Math.PI]}><torusGeometry args={[0.08, 0.022, 8, 16, Math.PI]} /><meshStandardMaterial color={INK} roughness={0.5} /></mesh>
    </group>
  );
}

/** 黃鉅燊 (OG_Matcha), drawn as himself like the advisor: skin-clay gumdrop, short black centre-parted hair, thin round gold
    glasses, a navy blazer over a white shirt with a matcha pocket square, an expo badge
    and a tea leaf growing from the crown. Unlike everyone else on the shelf he keeps busy on his own: every 15 s he curls
    a dumbbell, types on a laptop whose green candles grow, then looks around and pushes up his glasses. A tap (tapOg)
    pushes the glasses at once; five quick taps pop five gold medals (his five national first prizes). Stands on y = 0
    with his own shoes, about as tall as the gumdrop. */
export const OG = { skin: '#f1c9a5', suit: '#22335a', shirt: '#f4f5f7', hair: '#1c1d22', gold: '#c9a35a', matcha: '#7fae4a', leaf: '#5d9b3c', shoe: '#1f2430' };
/** Taps from the page reach the figure through this shared object (seconds on the performance clock). */
export const ogTap = { at: -99, medals: -99, times: [] as number[] };
export function tapOg() {
  const now = performance.now() / 1000;
  ogTap.at = now;
  ogTap.times = [...ogTap.times.filter((t) => now - t < 2.5), now];
  if (ogTap.times.length >= 5) { ogTap.medals = now; ogTap.times = []; }
}
const CYCLE = 15;
const smooth = (a: number, b: number, t: number) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
/** 0 → 1 → 0: rises over [a, a + f], holds, falls over [b − f, b]. */
const win = (t: number, a: number, b: number, f = 0.35) => smooth(a, a + f, t) * (1 - smooth(b - f, b, t));
const SUIT_TOP = 0.8;
const ARM_REST = 0.35;

export function OgMatcha({ reduce }: { reduce: boolean }) {
  const look = useRef<Group>(null);
  const eyes = useRef<Group>(null);
  const leaf = useRef<Group>(null);
  const armL = useRef<Group>(null);
  const armR = useRef<Group>(null);
  const bell = useRef<Group>(null);
  const laptop = useRef<Group>(null);
  const candles = useRef<(Mesh | null)[]>([]);
  const specs = useRef<Group>(null);
  const glint = useRef<Group>(null);
  const medals = useRef<Group>(null);
  const t0 = useRef(Math.random() * 4);
  // 「後端工程師」 on the laptop screen, drawn once into a texture (no font loader needed)
  const title = useMemo(() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 78;
    const g = c.getContext('2d')!;
    const zh = document.documentElement.lang.startsWith('zh');
    g.fillStyle = '#e8f6ee'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `700 ${zh ? 54 : 46}px "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif`;
    g.fillText(zh ? '後端工程師' : 'Backend Engineer', 256, 42);
    const tex = new CanvasTexture(c); tex.colorSpace = SRGBColorSpace; tex.anisotropy = 4;
    return tex;
  }, []);
  const q = useRef(1);

  const suit = useMemo(() => {
    const pts: Vector2[] = [new Vector2(0, 0)];
    for (let i = 0; i <= 14; i++) { const y = (SUIT_TOP * i) / 14; pts.push(new Vector2(bodyX(y) * 1.03 + 0.002, y)); }
    return pts;
  }, []);
  const clay = (c: string, rough = 0.88) => <meshStandardMaterial color={c} roughness={rough} />;
  const gold = <meshStandardMaterial color={OG.gold} roughness={0.3} metalness={0.75} />;
  const eyeY = 1.26;

  useFrame(({ clock }) => {
    const now = performance.now() / 1000;
    if (reduce) {
      bell.current?.scale.setScalar(0.001);
      laptop.current?.scale.setScalar(0.001);
      glint.current?.scale.setScalar(0.001);
      if (medals.current) medals.current.visible = false;
      return;
    }
    // window.__ogT pins the clock (used to film and test each act)
    const pin = (globalThis as { __ogT?: number }).__ogT;
    const T = typeof pin === 'number' ? pin : clock.getElapsedTime() + t0.current;
    const t = T % CYCLE;
    if (eyes.current) eyes.current.scale.y = (T % 3.7) < 0.13 ? 0.15 : 1;

    // act 1, 0.4–4.4 s: two dumbbell curls with the left arm
    // a tap or the medals put whatever he is doing aside (eased, so the laptop folds away rather than vanishing)
    const sinceTap = now - ogTap.at, sinceMedals = now - ogTap.medals;
    const free = (sinceTap >= 0 && sinceTap < 1.3) || (sinceMedals >= 0 && sinceMedals < 3.2) ? 0 : 1;
    q.current += (free - q.current) * 0.12;
    const curl = win(t, 0.4, 4.4, 0.4) * q.current;
    const rep = 0.5 - 0.5 * Math.cos((Math.max(0, t - 0.8) * Math.PI * 2) / 1.6);
    // act 2, 5–10.5 s: the laptop pops up, both hands type, three green candles grow one by one
    const lap = win(t, 5, 10.5, 0.45) * q.current;
    // act 3, 11–13.4 s: looks left and right; at 13 s (or right after a tap) pushes the glasses up
    const peek = win(t, 11, 13.4, 0.5) * q.current;
    const push = sinceTap >= 0 && sinceTap < 1.2 ? sinceTap : t >= 13 && t < 14.2 ? t - 13 : -1;
    const raise = push >= 0 ? win(push, 0, 1.2, 0.3) : 0;

    if (look.current) look.current.rotation.y = peek * 0.42 * Math.sin((t - 11) * 2.6);
    if (armL.current) {
      armL.current.rotation.z = -ARM_REST + lap * 0.2;
      armL.current.rotation.x = -curl * (0.5 + 1.7 * rep) - lap * (1.15 + Math.sin(T * 19) * 0.13);
    }
    if (armR.current) {
      armR.current.rotation.z = ARM_REST - lap * 0.2 + raise * 2.25;
      armR.current.rotation.x = -lap * (1.15 + Math.sin(T * 19 + 1.7) * 0.13) - raise * 0.55;
    }
    bell.current?.scale.setScalar(Math.max(0.001, curl));
    laptop.current?.scale.setScalar(Math.max(0.001, lap * 1.35));
    candles.current.forEach((c, i) => { if (c) c.scale.y = Math.max(0.001, smooth(5.9 + i * 0.9, 6.5 + i * 0.9, t)); });
    if (specs.current) specs.current.position.y = push >= 0 ? 0.05 * win(push, 0.45, 0.9, 0.15) : 0;
    if (glint.current) {
      const g = push >= 0 ? win(push, 0.7, 1.2, 0.15) : 0;
      glint.current.scale.setScalar(Math.max(0.001, g));
      glint.current.rotation.z = T * 3;
    }
    // the tea leaf always sways a little; a tap sets it wobbling
    if (leaf.current) leaf.current.rotation.z = -0.25 + Math.sin(T * 2.3) * 0.16 + (sinceTap >= 0 && sinceTap < 2 ? Math.exp(-3 * sinceTap) * Math.sin(sinceTap * 22) * 0.45 : 0);
    // five quick taps: five gold medals pop over his head in a fan, spin, and go
    if (medals.current) {
      const d = sinceMedals;
      medals.current.visible = d >= 0 && d < 3.2;
      if (medals.current.visible) medals.current.children.forEach((m, i) => {
        const k = smooth(i * 0.09, i * 0.09 + 0.35, d) * (1 - smooth(2.6, 3.2, d));
        m.scale.setScalar(Math.max(0.001, k));
        // a halo round his head: −62° … +62° from the top
        const a = ((i - 2) / 2) * 1.08;
        m.position.set(Math.sin(a) * 1.3, 1.3 + Math.cos(a) * 0.95 + d * 0.04, 0.35);
        m.rotation.y = d * 5 + i;
      });
    }
  });

  return (
    <group>
      <group ref={look}>
        {/* body and ears */}
        <mesh position={[0, BODY_Y, 0]} scale={R} castShadow><sphereGeometry args={[1, 48, 36]} />{clay(OG.skin)}</mesh>
        {[-1, 1].map((s) => <mesh key={s} position={[s * 0.98, 1.24, -0.05]} scale={[0.5, 1, 0.8]} castShadow><sphereGeometry args={[0.16, 16, 12]} />{clay(OG.skin)}</mesh>)}
        {/* blazer: the lower body wrapped a hair wider, a rolled neckline, white shirt V and collar, navy lapels */}
        <mesh scale={[1, 1, R[2] / R[0]]} castShadow><latheGeometry args={[suit, 48]} />{clay(OG.suit)}</mesh>
        <mesh position={[0, SUIT_TOP, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, R[2] / R[0], 1]}><torusGeometry args={[bodyX(SUIT_TOP) * 1.03, 0.045, 10, 48]} />{clay(OG.suit)}</mesh>
        <mesh position={[0, SUIT_TOP - 0.13, surfaceZ(0, SUIT_TOP - 0.13) + 0.03]} rotation={[0.2, 0, Math.PI]} scale={[1, 1, 0.25]}><coneGeometry args={[0.2, 0.3, 3]} />{clay(OG.shirt, 0.7)}</mesh>
        {[-1, 1].map((s) => (
          <mesh key={`l${s}`} position={[s * 0.33, SUIT_TOP - 0.17, surfaceZ(s * 0.33, SUIT_TOP - 0.17) + 0.05]} rotation={[0.3, s * 0.45, Math.PI + s * 0.3]} scale={[1.1, 1.2, 0.14]} castShadow>
            <coneGeometry args={[0.17, 0.36, 3]} />{clay(OG.suit, 0.8)}
          </mesh>
        ))}
        {[0.4, 0.26].map((y) => <mesh key={y} position={[0, y, surfaceZ(0, y) + 0.04]} scale={[1, 1, 0.5]}><sphereGeometry args={[0.035, 12, 8]} />{clay('#11182a', 0.6)}</mesh>)}
        {/* matcha pocket square on the breast pocket */}
        <mesh position={[0.5, 0.5, surfaceZ(0.5, 0.5) + 0.03]} rotation={[0, 0.55, 0]} scale={[1, 0.8, 0.3]}><coneGeometry args={[0.09, 0.14, 3]} />{clay(OG.matcha, 0.7)}</mesh>
        <mesh position={[0.49, 0.44, surfaceZ(0.49, 0.44) + 0.02]} rotation={[0, 0.55, 0]}><boxGeometry args={[0.22, 0.025, 0.02]} />{clay('#18264a')}</mesh>
        {/* expo badge on a lanyard */}
        <mesh position={[-0.27, 0.66, surfaceZ(-0.27, 0.66) + 0.03]} rotation={[0, -0.3, 0.55]}><capsuleGeometry args={[0.014, 0.24, 4, 8]} />{clay('#3e64b8', 0.6)}</mesh>
        <group position={[-0.36, 0.42, surfaceZ(-0.36, 0.42) + 0.05]} rotation={[0.05, -0.42, 0.06]}>
          <mesh castShadow><boxGeometry args={[0.2, 0.25, 0.03]} />{clay('#ffffff', 0.5)}</mesh>
          <mesh position={[0, 0.085, 0.017]}><boxGeometry args={[0.2, 0.06, 0.005]} />{clay('#3e64b8', 0.6)}</mesh>
          <mesh position={[0, -0.03, 0.017]}><boxGeometry args={[0.12, 0.02, 0.005]} />{clay('#b9c3d3', 0.6)}</mesh>
        </group>
        {/* hair: a smooth cap and a centre-parted fringe */}
        <mesh position={[0, BODY_Y + 0.02, -0.03]} scale={[R[0] * 1.05, R[1] * 1.04, R[2] * 1.07]} castShadow>
          <sphereGeometry args={[1, 40, 20, 0, Math.PI * 2, 0, 0.8]} />{clay(OG.hair, 0.8)}
        </mesh>
        {/* a centre part: two caps, each tipped toward one brow, so the fringe falls to both sides and rises in the middle */}
        {[-1, 1].map((s) => (
          <mesh key={`f${s}`} position={[0, BODY_Y + 0.02, -0.01]} rotation={[0.3, 0, s * 0.55]} scale={[R[0] * 1.07, R[1] * 1.05, R[2] * 1.09]} castShadow>
            <sphereGeometry args={[1, 40, 20, 0, Math.PI * 2, 0, 0.72]} />{clay(OG.hair, 0.8)}
          </mesh>
        ))}
        {/* the tea leaf from the crown (OG_Matcha) */}
        <group ref={leaf} position={[0.14, 2.22, 0.05]} rotation={[0, 0, -0.25]}>
          <mesh position={[0, 0.1, 0]}><cylinderGeometry args={[0.022, 0.028, 0.22, 8]} />{clay(OG.leaf, 0.6)}</mesh>
          <mesh position={[0.1, 0.27, 0]} rotation={[0.2, 0, -0.7]} scale={[0.11, 0.24, 0.035]} castShadow><sphereGeometry args={[1, 20, 14]} /><meshStandardMaterial color={OG.leaf} roughness={0.35} /></mesh>
          <mesh position={[0.1, 0.27, 0.03]} rotation={[0.2, 0, -0.7]}><boxGeometry args={[0.012, 0.36, 0.01]} />{clay('#86c25a', 0.5)}</mesh>
        </group>
        {/* brows, face, then the round gold glasses (they lift when pushed) */}
        {[-1, 1].map((s) => (
          <mesh key={`w${s}`} position={[s * 0.31, 1.47, surfaceZ(s * 0.31, 1.47) + 0.02]} rotation={[0, s * 0.3, s * -0.06 + Math.PI / 2]}><capsuleGeometry args={[0.028, 0.18, 4, 8]} />{clay(OG.hair)}</mesh>
        ))}
        <group ref={eyes} position={[0, eyeY, 0]}>
          {[-0.3, 0.3].map((x) => (
            <mesh key={x} position={[x, 0, surfaceZ(x, eyeY)]} scale={[1, 1.25, 0.55]}><sphereGeometry args={[0.095, 20, 14]} /><meshStandardMaterial color={INK} roughness={0.45} /></mesh>
          ))}
        </group>
        {[-0.56, 0.56].map((x) => (
          <mesh key={x} position={[x, 1.02, surfaceZ(x, 1.02)]} rotation={[0, x * 0.9, 0]} scale={[1, 0.6, 0.35]}><sphereGeometry args={[0.13, 20, 14]} /><meshStandardMaterial color="#ff8ea0" roughness={0.9} transparent opacity={0.75} /></mesh>
        ))}
        <mesh position={[0, 1.1, surfaceZ(0, 1.1) + 0.01]} rotation={[0, 0, Math.PI]}><torusGeometry args={[0.08, 0.02, 8, 16, Math.PI]} /><meshStandardMaterial color={INK} roughness={0.5} /></mesh>
        <group ref={specs}>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.3, eyeY, surfaceZ(s * 0.3, eyeY) + 0.06]} rotation={[0, s * 0.32, 0]}><torusGeometry args={[0.175, 0.018, 10, 40]} />{gold}</mesh>
          ))}
          <mesh position={[0, eyeY + 0.01, surfaceZ(0.13, eyeY) + 0.07]} scale={[1, 0.55, 1]}><torusGeometry args={[0.13, 0.016, 8, 20, Math.PI]} />{gold}</mesh>
          <group ref={glint} position={[0.4, eyeY + 0.08, surfaceZ(0.4, eyeY) + 0.12]} scale={0.001}>
            <mesh><boxGeometry args={[0.26, 0.035, 0.01]} /><meshBasicMaterial color="#ffffff" /></mesh>
            <mesh rotation={[0, 0, Math.PI / 2]}><boxGeometry args={[0.26, 0.035, 0.01]} /><meshBasicMaterial color="#ffffff" /></mesh>
          </group>
        </group>
        {/* nub arms (navy sleeve, skin hand), hinged at the shoulder; the left one holds the dumbbell */}
        {([[-1, armL], [1, armR]] as const).map(([s, ref]) => (
          <group key={`a${s}`} ref={ref} position={[s * 0.88, 0.66, 0.08]} rotation={[0, 0, s * ARM_REST]}>
            <mesh position={[0, -0.18, 0]} castShadow><capsuleGeometry args={[0.12, 0.2, 6, 12]} />{clay(OG.suit)}</mesh>
            <mesh position={[0, -0.4, 0]} castShadow><sphereGeometry args={[0.105, 16, 12]} />{clay(OG.skin)}</mesh>
            {s < 0 && (
              <group ref={bell} position={[0, -0.44, 0.02]} scale={0.001}>
                <mesh rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.03, 0.03, 0.42, 10]} /><meshStandardMaterial color="#8b95a3" roughness={0.35} metalness={0.6} /></mesh>
                {[-1, 1].map((k) => <mesh key={k} position={[k * 0.18, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow><cylinderGeometry args={[0.1, 0.1, 0.08, 18]} />{clay('#4a5260', 0.5)}</mesh>)}
              </group>
            )}
          </group>
        ))}
      </group>
      {/* laptop: pops up in front of him; the screen draws three rising green candles */}
      <group ref={laptop} position={[0, 0.42, 1.6]} rotation={[0.1, 0, 0]} scale={0.001}>
        <mesh castShadow><boxGeometry args={[0.8, 0.05, 0.52]} />{clay('#9aa4b2', 0.4)}</mesh>
        <group position={[0, 0.025, -0.25]} rotation={[-0.22, 0, 0]}>
          <mesh position={[0, 0.26, 0]} castShadow><boxGeometry args={[0.8, 0.52, 0.035]} />{clay('#9aa4b2', 0.4)}</mesh>
          <mesh position={[0, 0.26, 0.019]}><planeGeometry args={[0.72, 0.44]} /><meshBasicMaterial color="#0f1b26" /></mesh>
          {/* the owner's joke: like the meme, the screen he shows you says what he is */}
          <mesh position={[0, 0.425, 0.022]}><planeGeometry args={[0.66, 0.1]} /><meshBasicMaterial map={title} transparent /></mesh>
          {[0, 1, 2].map((i) => (
            <mesh key={i} ref={(m) => { candles.current[i] = m; }} position={[-0.2 + i * 0.2, 0.12 + i * 0.045, 0.024]} scale={[1, 0.001, 1]}>
              <boxGeometry args={[0.12, 0.1 + i * 0.05, 0.004]} /><meshBasicMaterial color="#3ddc84" />
            </mesh>
          ))}
        </group>
      </group>
      {/* five gold medals (only after five quick taps) */}
      <group ref={medals} visible={false}>
        {[0, 1, 2, 3, 4].map((i) => (
          <group key={i} position={[(i - 2) * 0.46, 2.6, 0.3]} scale={0.001}>
            <mesh rotation={[Math.PI / 2, 0, 0]} castShadow><cylinderGeometry args={[0.17, 0.17, 0.05, 28]} /><meshStandardMaterial color="#f2c230" emissive="#6b4a00" roughness={0.35} metalness={0.25} /></mesh>
            <mesh position={[0, 0.24, 0]}><boxGeometry args={[0.12, 0.16, 0.02]} />{clay(i % 2 ? '#e2574c' : '#4f7fc4', 0.6)}</mesh>
          </group>
        ))}
      </group>
      {/* shoes */}
      {[-0.42, 0.42].map((x) => (
        <mesh key={x} position={[x, 0.1, 0.2]} scale={[1, 0.55, 1.25]} castShadow><sphereGeometry args={[0.24, 20, 14]} />{clay(OG.shoe, 0.55)}</mesh>
      ))}
    </group>
  );
}

// 侯威華's figure is a Blender model (three/weihua.tsx): its loader and the file come in only where he appears
const WeiHua = lazy(() => import('./weihua'));
// 陳昱斌's racing driver and his GT3 car (three/yubin.tsx): loaded only where he appears
const YuBin = lazy(() => import('./yubin'));
/** Any whole-figure design, by name. `scooter`: 侯威華 brings his scooter (only on his own page). */
export function ModelFigure({ model, reduce, scooter = false }: { model: Model; reduce: boolean; scooter?: boolean }) {
  if (model === 'prof') return <Professor reduce={reduce} />;
  if (model === 'wei-hua') return <Suspense fallback={null}><WeiHua reduce={reduce} scooter={scooter} /></Suspense>;
  // `scooter` means "with his vehicle": for 陳昱斌 that is the car and the pit board
  if (model === 'yu-bin') return <Suspense fallback={null}><YuBin reduce={reduce} car={scooter} /></Suspense>;
  return <OgMatcha reduce={reduce} />;
}
