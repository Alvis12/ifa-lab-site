import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CanvasTexture, Color, SRGBColorSpace, Vector3, type DirectionalLight, type Group, type HemisphereLight, type Mesh, type MeshStandardMaterial, type PerspectiveCamera, type PointLight, type Sprite } from 'three';
import { RoundedBox, TagSprite, useDark, CLAY } from './util';
import { DIVE_MS, type Bar } from './ClayKline';

/** Clay palette (light values; the scene keeps one look in both themes, like a physical toy). */
const UP = CLAY.up;
const DOWN = CLAY.down;
const PLATE = '#f3f5f8';
const PLATE_DARK = '#5a6780';
const SUN = '#f2b544';
const FUR = '#3a4252';


/** A clay desk nameplate in front of each candle, tilted toward the viewer so the name reads at a glance. */
function Label({ text, x, dark, on, fill }: { text: string; x: number; dark: boolean; on: boolean; fill: string }) {
  // redraw once the web font for these glyphs has arrived
  const [fontReady, setFontReady] = useState(0);
  useEffect(() => {
    document.fonts?.load(`120px Huninn`, text).then(() => setFontReady(1), () => {});
  }, [text]);
  const tex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 280;
    const g = c.getContext('2d')!;
    g.fillStyle = dark && !on ? '#eef3ff' : '#1d2633'; // R111 night: pale letters on a dark plate, like a lit stall sign
    g.font = '400 120px Huninn, Fredoka, "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    // jury 25: ~11 px tall and seen at a slant, the thin strokes faded on the pale plate: each line is drawn with a stroke of its own colour (a heavier weight)
    g.strokeStyle = g.fillStyle as string; g.lineWidth = 4; g.lineJoin = 'round';
    const put = (s: string, x: number, y: number, m?: number) => { g.strokeText(s, x, y, m); g.fillText(s, x, y, m); };
    // long names: CJK splits in half, Latin splits at a space; a single long word shrinks to fit instead
    const w = g.measureText(text).width;
    const cjk = /[㐀-鿿]/.test(text);
    const sp = text.lastIndexOf(' ', Math.ceil(text.length / 2) + 1);
    // short Latin names ("Apps & Viz") shrink onto one line instead of breaking
    // CJK that does not fit goes to two lines at near-full size (after 與 when there is one), never a shrunken single line
    const cut = text.indexOf('與') > 0 ? text.indexOf('與') + 1 : Math.ceil(text.length / 2);
    const lines = w <= 480 || (!cjk && text.length <= 12) ? [text]
      : cjk ? [text.slice(0, cut).trim(), text.slice(cut).trim()]
      : sp > 0 ? [text.slice(0, sp).trim(), text.slice(sp).trim()]
      : [text];
    if (lines.length === 1) {
      if (w > 480) g.font = g.font.replace('120px', `${Math.floor((120 * 480) / w)}px`);
      put(text, 256, 148);
    } else { g.font = g.font.replace('120px', '104px'); put(lines[0], 256, 84, 490); put(lines[1], 256, 204, 490); }
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
    return t;
  }, [text, dark, fontReady, on]);
  useEffect(() => () => tex.dispose(), [tex]);
  // the plate wears a pale coat of its area colour, so board, legend and cards all speak one colour code
  const tint = useMemo(() => '#' + new Color(fill).lerp(new Color(dark ? '#1c2334' : '#ffffff'), dark ? 0.6 : 0.66).getHexString(), [fill, dark]);
  return (
    <group position={[x, on ? 0.18 : 0, 0.82]} rotation={[on ? -0.42 : -0.56, 0, 0]}>
      <RoundedBox args={[1.14, 0.62, 0.12]} radius={0.05} smoothness={3} position={[0, 0.31, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={on ? fill : tint} roughness={0.9} />
      </RoundedBox>
      <mesh position={[0, 0.31, 0.062]}>
        <planeGeometry args={[1.1, 0.6]} />
        <meshBasicMaterial map={tex} transparent toneMapped={false} />
      </mesh>
    </group>
  );
}

/** R111 night market: 0 by day, 1 at night (dark theme), eased between so a theme switch dims the board like dusk.
    Candles glow from inside like lanterns, the coins become lamps that light the board, the cat curls up asleep. */
const nite = { v: -1 };
const NIGHT_GLOW = 0.5;

/** R110 knead: true while the visitor pulls a candle out of the board (other candles then ignore the pointer). */
let kneading = false;

/** One candle = one research area. Body height grows with the number of works in that area. */
function Candle({ bar, x, base, up, reduce, onHover, onPick, on, tag, unit }: { bar: Bar; x: number; base: number; up: boolean; reduce: boolean; onHover: (b: Bar | null) => void; onPick: (b: Bar, at: Vector3) => void; on: boolean; tag: boolean; unit: string }) {
  const g = useRef<Group>(null);
  const lift = useRef<Group>(null);
  const squish = useRef({ v: 0, x: 0 }); // spring state for the press-and-bounce
  const bodyH = 0.45 + bar.count * 0.16;
  // timeline: when the count changes, the new geometry starts at the old height and eases to the new one;
  // an area with no work yet shrinks to a stub
  const hs = useRef({ x: 1, to: 1, prev: bodyH });
  if (hs.current.prev !== bodyH) {
    const h = hs.current;
    h.x = reduce ? 1 : (h.x * (0.45 + h.prev)) / (0.45 + bodyH);
    h.prev = bodyH;
  }
  hs.current.to = bar.count === 0 ? 0.001 : 1; // no work yet: the candle is not on the board
  const color = (CLAY as Record<string, string>)[bar.clay] ?? (up ? UP : DOWN); // area colour, same as the cards below
  const mats = useRef<(MeshStandardMaterial | null)[]>([]);

  useFrame((_, dt) => {
    const glow = Math.max(on ? 0.35 : 0, nite.v * (on ? 0.9 : NIGHT_GLOW));
    for (const m of mats.current) if (m) m.emissiveIntensity = glow;
    const s = squish.current;
    // critically-damped-ish spring back to 0
    const k = 180, d = 14;
    s.v += (-k * s.x - d * s.v) * Math.min(dt, 1 / 30);
    s.x += s.v * Math.min(dt, 1 / 30);
    // R105: no rise on load: the still picture before the canvas is a capture of this finished board (public/kline/),
    // so the swap is a crossfade between two matching frames; the opening (ClayKline) is what grows the board
    const h = hs.current;
    h.x += (h.to - h.x) * (reduce ? 1 : Math.min(1, dt * 9));
    // picked: the candle rises a little off the board
    if (lift.current) lift.current.position.y += ((on ? 0.28 : 0) - lift.current.position.y) * (reduce ? 1 : Math.min(1, dt * 10));
    if (g.current) {
      const sy = Math.max(0.001, h.x) * (1 + s.x);
      g.current.scale.set(1 - s.x * 0.5, sy, 1 - s.x * 0.5);
      g.current.visible = sy > 0.02; // a flattened candle would z-fight with the board
    }
  });

  const poke = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (!reduce) squish.current.v -= 4.5;
  };

  return (
    <group position={[x, base, 0]}>
      {on && tag && <TagSprite text={`${bar.name} · ${bar.count} ${unit}`} position={[0, bodyH + 1.2, 0.9]} height={0.46} />}
      <group ref={lift}>
      <group
        ref={g}
        onPointerOver={(e) => { e.stopPropagation(); if (kneading) return; onHover(bar); document.body.style.cursor = 'var(--cur-paw, pointer)'; poke(e); }}
        onPointerOut={() => { onHover(null); document.body.style.cursor = ''; }}
        onPointerDown={(e) => e.stopPropagation()} // R110: a press on a candle is not a press on the board behind it (knead)
        onClick={(e) => { e.stopPropagation(); onPick(bar, (g.current ?? e.eventObject).localToWorld(new Vector3(0, bodyH / 2 + 0.35, 0))); }}
      >
        <mesh position={[0, bodyH / 2 + 0.35, 0]} castShadow>
          <capsuleGeometry args={[0.07, bodyH + 0.55, 4, 12]} />
          <meshStandardMaterial ref={(m) => { mats.current[0] = m; }} color={color} roughness={0.85} emissive={color} emissiveIntensity={0} />
        </mesh>
        <RoundedBox args={[0.7, bodyH, 0.7]} radius={0.2} smoothness={5} position={[0, bodyH / 2 + 0.35, 0]} castShadow receiveShadow>
          <meshStandardMaterial ref={(m) => { mats.current[1] = m; }} color={color} roughness={0.85} emissive={color} emissiveIntensity={0} />
        </RoundedBox>
      </group>
      </group>
    </group>
  );
}

/** R110 "knead your own candle": a lump of grey clay pulled up out of the board where the visitor pressed. Its height
    follows the pointer (desktop) or grows a step per tap (touch); it wobbles like clay on every change and takes the
    colour of the area the visitor picks. */
export type Mine = { x: number; z: number; clay: string | null };
function MineCandle({ m, h, reduce }: { m: Mine; h: { current: { to: number } }; reduce: boolean }) {
  const g = useRef<Group>(null);
  const s = useRef({ y: 0.001, v: 0 });
  const color = m.clay ? (CLAY as Record<string, string>)[m.clay] ?? CLAY.grey : CLAY.grey;
  const mats = useRef<(MeshStandardMaterial | null)[]>([]);
  useFrame((_, dt) => {
    for (const q of mats.current) if (q) q.emissiveIntensity = nite.v * NIGHT_GLOW;
    const st = s.current, to = Math.max(0.001, h.current.to), k = Math.min(dt, 1 / 30);
    if (reduce) { st.y = to; st.v = 0; }
    else { st.v += (-(st.y - to) * 160 - st.v * 11) * k; st.y += st.v * k; } // a soft spring: overshoots a little, like clay
    if (g.current) {
      const y = Math.max(0.001, st.y), bulge = Math.min(0.25, Math.abs(st.v) * 0.04);
      g.current.scale.set(1 + bulge, y, 1 + bulge);
      g.current.visible = y > 0.02;
    }
  });
  return (
    <group position={[m.x, 0, m.z]}>
      <group ref={g}>
        <mesh position={[0, 0.5, 0]} castShadow>
          <capsuleGeometry args={[0.07, 1.4, 4, 12]} />
          <meshStandardMaterial ref={(q) => { mats.current[0] = q; }} color={color} emissive={color} emissiveIntensity={0} roughness={0.92} />
        </mesh>
        <RoundedBox args={[0.7, 1, 0.7]} radius={0.2} smoothness={5} position={[0, 0.5, 0]} castShadow receiveShadow>
          <meshStandardMaterial ref={(q) => { mats.current[1] = q; }} color={color} emissive={color} emissiveIntensity={0} roughness={0.92} />
        </RoundedBox>
      </group>
    </group>
  );
}

// owner 12/03: the coin was a toy floating in mid-air that juries could not read. It is now a crown: it spins above the
// candle with the most work, and during the timeline it hops to the candle that grew that year. A click still flips it.
function Coin({ to, reduce, onFlip }: { to: [number, number, number] | null; reduce: boolean; onFlip: () => void }) {
  const g = useRef<Group>(null);
  const m = useRef<Mesh>(null);
  const flip = useRef(1); // 0→1 over one flip
  const hop = useRef({ from: new Vector3(), t: 1, set: false });
  const mat = useRef<MeshStandardMaterial>(null);
  const lamp = useRef<PointLight>(null);
  const key = to ? to.join(',') : '';
  useEffect(() => {
    if (!to || !g.current) return;
    const h = hop.current;
    g.current.visible = true;
    if (!h.set || reduce) { g.current.position.set(...to); h.set = true; h.t = 1; return; }
    h.from.copy(g.current.position); h.t = 0;
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(({ clock }, dt) => {
    // night: the coin is a lamp; its light stays in the scene by day at 0 (adding a light later recompiles every shader)
    if (mat.current) mat.current.emissiveIntensity = nite.v * 0.5;
    if (lamp.current) lamp.current.intensity = nite.v * 7 * (reduce ? 1 : 0.92 + Math.sin(clock.getElapsedTime() * 3.1) * 0.08);
    if (!g.current || !to) return;
    const h = hop.current;
    const t = clock.getElapsedTime();
    if (h.t < 1) {
      h.t = Math.min(1, h.t + dt / 0.55);
      const e = h.t < 0.5 ? 2 * h.t * h.t : 1 - (-2 * h.t + 2) ** 2 / 2; // ease in-out between candles
      g.current.position.set(h.from.x + (to[0] - h.from.x) * e, h.from.y + (to[1] - h.from.y) * e + Math.sin(Math.PI * h.t) * 0.9, h.from.z + (to[2] - h.from.z) * e);
    } else if (!reduce) g.current.position.set(to[0], to[1] + Math.sin(t * 1.4) * 0.06, to[2]);
    else g.current.position.set(...to);
    if (reduce || !m.current) return;
    const f = flip.current;
    if (f < 1) flip.current = Math.min(1, f + dt / 0.7);
    m.current.position.y = Math.sin(Math.PI * flip.current) * 0.7; // a flip tosses it up and back
    g.current.rotation.y = t * 1.2 + (f < 1 ? flip.current * Math.PI * 4 : 0); // slow spin, like a coin on a pedestal
  });
  return (
    <group ref={g} visible={false}>
      <mesh
        ref={m} rotation={[Math.PI / 2, 0, 0]} castShadow
        onClick={(e) => { e.stopPropagation(); if (flip.current >= 1) flip.current = 0; onFlip(); }}
        onPointerDown={(e) => e.stopPropagation()}
        onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = 'var(--cur-paw, pointer)'; }}
        onPointerOut={() => { document.body.style.cursor = ''; }}
      >
        {/* jury 26/28: small, the yellow candle's gold with a little sheen; the title still leads */}
        <cylinderGeometry args={[0.26, 0.26, 0.1, 40]} />
        <meshStandardMaterial ref={mat} color="#e9c15f" roughness={0.45} metalness={0.25} emissive={SUN} emissiveIntensity={0} />
        <pointLight ref={lamp} color="#ffc768" intensity={0} distance={6} decay={1.6} />
      </mesh>
    </group>
  );
}

/** The advisor's cat, because of course. */
/** A small pale "z" drawn once, for the sleeping cat. */
function useZ() {
  const t = useMemo(() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.font = '700 52px system-ui, sans-serif'; g.fillStyle = '#dfe7ff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('z', 32, 34);
    const x = new CanvasTexture(c); x.colorSpace = SRGBColorSpace; return x;
  }, []);
  useEffect(() => () => t.dispose(), [t]);
  return t;
}

function Cat({ reduce, targetX, targetZ = null, dark, onPet, homeX = 4.0 }: { reduce: boolean; targetX: number | null; targetZ?: number | null; dark: boolean; onPet: () => void; homeX?: number }) {
  const tail = useRef<Mesh>(null);
  const hop = useRef(1);
  const head = useRef<Group>(null);
  const body = useRef<Group>(null);
  const trunk = useRef<Mesh>(null);
  const eyes = useRef<(Mesh | null)[]>([]);
  const zs = useRef<(Sprite | null)[]>([]);
  const zTex = useZ();
  // R111 night: asleep at home in the dark; a pet (or a hovered candle) wakes it for a while
  const zz = useRef(-1); // -1 until the first frame: a board that opens at night opens with the cat already asleep (as in its still picture)
  const wake = useRef(0);
  const pose = (t: number, k: number) => {
    const z = Math.max(0, zz.current);
    if (head.current) {
      head.current.position.set(0.55 + z * 0.2, 1.15 - z * 0.42, z * 0.05);
      head.current.rotation.z = (reduce ? 0 : Math.sin(t * 0.9) * 0.06) * (1 - z) - z * 0.32;
    }
    for (const e of eyes.current) if (e) e.scale.y = 1 - z * 0.85;
    if (trunk.current) trunk.current.scale.y = 0.85 * (1 + (reduce ? 0 : Math.sin(t * 1.5)) * 0.035 * z);
    if (tail.current) {
      tail.current.rotation.z = (0.6 + (reduce ? 0 : Math.sin(t * 2.2) * 0.25)) * (1 - z) + 1.45 * z;
      tail.current.position.set(-0.75 + z * 0.2, 0.85 - z * 0.5, z * 0.42);
    }
    zs.current.forEach((s, i) => {
      if (!s) return;
      const c = reduce ? 0.35 + i * 0.3 : (t * 0.32 + i / 3) % 1; // each z drifts up and fades, one after another
      s.position.set(0.8 + c * 0.25, 1.35 + c * 1.2, 0.2);
      s.scale.setScalar(0.22 + c * 0.22);
      s.material.opacity = z * Math.sin(Math.PI * c) * k;
    });
  };
  useFrame(({ clock }) => {
    if (!reduce) return;
    zz.current = dark && targetX === null && performance.now() > wake.current ? 1 : 0; // no easing, no drifting z's
    pose(clock.getElapsedTime(), 1);
  });
  // rests in the back-right corner, beside the last candle; trots to the front edge when a candle is hovered
  const home = { x: homeX, z: -1.25 }; // behind the last candle's shoulder, clear of its nameplate
  useFrame(({ clock }, dt) => {
    if (reduce) return;
    const t = clock.getElapsedTime();
    const b = body.current;
    if (b) {
      // jury 14: following the visitor's own candle (targetZ set, back row) it used to stop right in front of it and hide
      // it; it now sits beside it (same back row, or the back row when the candle stands in front), on whichever side has room
      // jury 28: trotting over to a hovered candle it ended up behind the next one (one ear showing); it now stays in
      // its corner, in full view. It still walks over to the visitor's own candle.
      const walk = targetX !== null && targetZ !== null;
      const side = targetX !== null && targetX + 0.9 <= homeX ? 0.9 : -0.9;
      const gx = !walk ? home.x : Math.min(homeX, Math.max(-3.6, targetX! + side));
      const gz = !walk ? home.z : targetZ! < -1.3 ? targetZ! : -1.15; // a front-row candle: the cat stays in the back row, off the nameplates // behind the picked candle's shoulder: it looks on without covering the nameplate or the tag
      const dx = gx - b.position.x, dz = gz - b.position.z;
      const d = Math.hypot(dx, dz);
      const k = d > 0 ? Math.min(d, dt * 3.4) / d : 0;
      b.position.x += dx * k;
      b.position.z += dz * k;
      const moving = d > 0.02;
      const face = moving ? Math.atan2(-dz, dx) : -0.5;
      b.rotation.y += (face - b.rotation.y) * Math.min(1, dt * 8);
      if (hop.current < 1) hop.current = Math.min(1, hop.current + dt / 0.5);
      b.position.y = (moving ? Math.abs(Math.sin(t * 14)) * 0.08 : 0) + Math.sin(Math.PI * hop.current) * 0.7;
      const sleepy = nite.v > 0.6 && targetX === null && !moving && hop.current >= 1 && performance.now() > wake.current;
      zz.current = zz.current < 0 ? (dark && targetX === null ? 1 : 0) : zz.current + ((sleepy ? 1 : 0) - zz.current) * Math.min(1, dt * (sleepy ? 1.2 : 6)); // dozes off slowly, wakes at once
    }
    pose(t, 1);
  });
  const fur = <meshStandardMaterial color={dark ? '#7d87a0' : FUR} emissive={dark ? '#46557c' : '#000000'} roughness={0.9} />; // night: a faint moonlit sheen, or the cat vanishes into the dark
  return (
    <group
      ref={body} position={[home.x, 0, home.z]} rotation={[0, -0.5, 0]} scale={0.72}
      onClick={(e) => { e.stopPropagation(); wake.current = performance.now() + 6000; if (hop.current >= 1) hop.current = 0; onPet(); }}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = 'var(--cur-paw, pointer)'; }}
      onPointerOut={() => { document.body.style.cursor = ''; }}
    >
      <mesh ref={trunk} position={[0, 0.5, 0]} scale={[1.15, 0.85, 0.9]} castShadow><sphereGeometry args={[0.62, 32, 24]} />{fur}</mesh>
      <group ref={head} position={[0.55, 1.15, 0]}>
        <mesh castShadow><sphereGeometry args={[0.46, 32, 24]} />{fur}</mesh>
        <mesh position={[-0.07, 0.45, 0.22]} rotation={[0, 0, 0.15]} castShadow><coneGeometry args={[0.16, 0.32, 16]} />{fur}</mesh>
        <mesh position={[-0.07, 0.45, -0.22]} rotation={[0, 0, 0.15]} castShadow><coneGeometry args={[0.16, 0.32, 16]} />{fur}</mesh>
        <mesh position={[0.43, -0.05, 0]}><sphereGeometry args={[0.06, 12, 8]} /><meshStandardMaterial color="#f2a3b3" roughness={0.8} /></mesh>
        <mesh ref={(m) => { eyes.current[0] = m; }} position={[0.35, 0.1, 0.17]}><sphereGeometry args={[0.07, 12, 8]} /><meshStandardMaterial color="#ffffff" roughness={0.6} /></mesh>
        <mesh ref={(m) => { eyes.current[1] = m; }} position={[0.35, 0.1, -0.17]}><sphereGeometry args={[0.07, 12, 8]} /><meshStandardMaterial color="#ffffff" roughness={0.6} /></mesh>
      </group>
      {[0, 1, 2].map((i) => (
        <sprite key={i} ref={(s) => { zs.current[i] = s; }} renderOrder={9}>
          <spriteMaterial map={zTex} transparent opacity={0} depthWrite={false} toneMapped={false} />
        </sprite>
      ))}
      <mesh ref={tail} position={[-0.75, 0.85, 0]} rotation={[0, 0, 0.6]} castShadow><capsuleGeometry args={[0.1, 0.8, 4, 12]} />{fur}</mesh>
    </group>
  );
}

/** Narrow (portrait-ish) canvases get a wider lens so the whole board stays in frame. */
function Lens() {
  const { camera, size } = useThree();
  useEffect(() => {
    const cam = camera as PerspectiveCamera;
    const aspect = size.width / size.height;
    cam.fov = aspect < 1.35 ? 27 * (1.35 / aspect) ** 0.9 : 27;
    cam.updateProjectionMatrix();
  }, [camera, size.width, size.height]);
  return null;
}

/** R110 dive: the camera flies into the clicked candle; ClayKline floods the frame with its colour and opens the research page. */
const LOOK = new Vector3(0.35, 1.1, 0);

function World({ bars, reduce, onHover, onDive, active, dark, onToy, lookAt, unit, mineClay, onMine, kneadReq }: { kneadReq: number; unit: string; bars: Bar[]; reduce: boolean; onHover: (b: Bar | null) => void; onDive: (b: Bar, at: { x: number; y: number }) => void; active: Bar | null; dark: boolean; onToy: (what: 'coin' | 'cat') => void; lookAt: string | null; mineClay: string | null; onMine: (made: boolean) => void }) {
  const compact = useThree((st) => st.size.width) < 560;
  const world = useRef<Group>(null);
  const target = useRef({ x: 0, y: 0 });
  const camera = useThree((st) => st.camera);
  const dive = useRef<{ t0: number; from: Vector3; to: Vector3; at: Vector3 } | null>(null);
  const [diving, setDiving] = useState(false); // the floating tag would fly into the lens with the camera
  // R110 knead: where the visitor's own candle stands, and how tall it should be
  const [mine, setMine] = useState<{ x: number; z: number } | null>(null);
  const mineH = useRef({ to: 0 });
  // jury 14: keyboard visitors could not knead at all; ClayKline's button bumps kneadReq and a candle rises in the free
  // back-row gap between the 3rd and 4th candles
  useEffect(() => {
    if (!kneadReq) return;
    setMine({ x: 0.02, z: -1.6 });
    mineH.current.to = 1.6;
    onMine(true);
  }, [kneadReq]); // eslint-disable-line react-hooks/exhaustive-deps
  const pull = useRef<{ y: number } | null>(null);
  // where a press on the board would knead the candle up
  const spotAt = (e: ThreeEvent<PointerEvent>) => {
    const p = world.current!.worldToLocal(e.point.clone());
    const x = Math.min(4.05, Math.max(-4.05, p.x));
    let z = Math.min(1.75, Math.max(-1.75, p.z));
    // jury 11/12: pressed in front of (or on top of) a candle, the new one stood over it and its nameplate; it steps
    // into the free back row behind the candles instead
    if (z > -1.3 && layout.some((l) => Math.abs(l.x - x) < 0.75)) z = -1.6;
    // jury 27: straight behind a candle it was hidden by it (and the cat); in the back row it slides into the nearest gap
    // (0.3 left of the middle: seen from the camera the back row sits a little to the right of the front one)
    if (z < -1.3 && layout.length > 1) {
      const xs = layout.map((l) => l.x).sort((a, b) => a - b);
      const gaps = xs.slice(1).map((b, i) => (b + xs[i]) / 2);
      return { x: gaps.reduce((g, c) => (Math.abs(c - x) < Math.abs(g - x) ? c : g)) - 0.3, z };
    }
    return { x, z };
  };
  // jury 12: kneading was hard to find; with a mouse on the bare board, a soft clay dent shows where a candle would rise
  const spot = useRef<Mesh>(null);
  const showSpot = (e: ThreeEvent<PointerEvent>) => {
    const m = spot.current;
    if (!m || !world.current) return;
    const bare = e.nativeEvent.pointerType === 'mouse' && !pull.current && !dive.current && !active; // over a candle, a press opens it instead
    m.visible = bare;
    if (bare) { const { x, z } = spotAt(e); m.position.set(x, 0.012, z); }
  };
  const knead = (e: ThreeEvent<PointerEvent>) => {
    if (dive.current || !world.current) return;
    e.stopPropagation();
    const { x, z } = spotAt(e);
    const same = mine && Math.hypot(mine.x - x, mine.z - z) < 0.8;
    if (e.nativeEvent.pointerType !== 'mouse') {
      // touch: a swipe here must still scroll the page, so each tap kneads it one step taller instead of a pull
      if (!same) { setMine({ x, z }); mineH.current.to = 0.8; } else mineH.current.to = Math.min(3.2, mineH.current.to + 0.6);
      onMine(true);
      return;
    }
    // jury 21: a pull that left the board selected the year text beside it; a mouse pull starts no text selection
    e.nativeEvent.preventDefault();
    if (!same) { setMine({ x, z }); mineH.current.to = 0.18; }
    const h0 = same ? mineH.current.to : 0.18;
    pull.current = { y: e.nativeEvent.clientY };
    kneading = true;
    onHover(null);
    document.body.style.cursor = 'var(--cur-grab, grabbing)';
    const move = (ev: PointerEvent) => { if (pull.current) mineH.current.to = Math.min(3.2, Math.max(0.18, h0 + (pull.current.y - ev.clientY) / 80)); };
    const up = () => {
      removeEventListener('pointermove', move);
      pull.current = null;
      kneading = false;
      document.body.style.cursor = '';
      // too small to count: it sinks back into the board
      if (mineH.current.to < 0.45) { mineH.current.to = 0; setTimeout(() => setMine(null), 400); onMine(false); }
      else onMine(true);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up, { once: true });
  };
  // back from the back-forward cache: the camera returns to where it was before the dive
  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      const d = dive.current;
      if (!e.persisted || !d) return;
      dive.current = null;
      setDiving(false);
      camera.position.copy(d.from);
      camera.lookAt(LOOK);
    };
    addEventListener('pageshow', back);
    return () => removeEventListener('pageshow', back);
  }, [camera]);
  const pick = (b: Bar, at: Vector3) => {
    if (dive.current) return;
    const ndc = at.clone().project(camera);
    // stop just outside the candle's face, on the line from the camera to its centre
    const to = at.clone().add(camera.position.clone().sub(at).normalize().multiplyScalar(0.5));
    if (!reduce) { dive.current = { t0: performance.now(), from: camera.position.clone(), to, at }; setDiving(true); }
    onDive(b, { x: (ndc.x + 1) / 2, y: (1 - ndc.y) / 2 });
  };

  // Rising trend: each candle opens near the previous close; colour follows the step direction.
  const layout = useMemo(() => {
    let level = 0;
    return bars.map((b, i) => {
      const up = i % 3 !== 1; // mostly up, a couple of red/green alternations
      const base = level;
      level += up ? 0.32 : -0.12;
      return { bar: b, x: -3.1 + i * 1.25, base: 0 * base, up };
    });
  }, [bars]);

  useFrame(({ pointer }) => {
    const d = dive.current;
    if (d) {
      // ease in-out cubic: a short wind-up, then the rush into the clay
      const t = Math.min(1, (performance.now() - d.t0) / DIVE_MS);
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      camera.position.lerpVectors(d.from, d.to, e);
      camera.lookAt(LOOK.clone().lerp(d.at, Math.min(1, e * 1.6)));
      return; // the board holds still under the dive (no pointer sway)
    }
    if (!world.current || reduce || pull.current) return; // and while a candle is being pulled out of it
    target.current.x += (pointer.x * 0.35 - target.current.x) * 0.05;
    target.current.y += (-pointer.y * 0.08 - target.current.y) * 0.05;
    world.current.rotation.y = target.current.x;
    world.current.rotation.x = target.current.y;
  });

  useFrame((_, dt) => {
    const to = dark ? 1 : 0;
    nite.v = nite.v < 0 || reduce ? to : nite.v + (to - nite.v) * Math.min(1, dt * 2.2); // dusk takes about a second
  });

  return (
    <group ref={world}>
      <group
        onPointerDown={(e) => { if (spot.current) spot.current.visible = false; knead(e); }}
        onPointerMove={showSpot}
        onPointerOver={() => { if (!pull.current) document.body.style.cursor = 'var(--cur-grab, grab)'; }}
        onPointerOut={() => { if (!pull.current) document.body.style.cursor = ''; if (spot.current) spot.current.visible = false; }}
      >
        <RoundedBox args={[9, 0.6, 4.4]} radius={0.28} smoothness={6} position={[0, -0.3, 0]} receiveShadow castShadow>
          <meshStandardMaterial color={dark ? PLATE_DARK : PLATE} roughness={0.9} />
        </RoundedBox>
      </group>
      <mesh ref={spot} rotation-x={-Math.PI / 2} visible={false} renderOrder={10} raycast={() => null}>
        {/* a ring drawn over everything: it marks the spot even when that spot is in the back row behind the candles */}
        <ringGeometry args={[0.26, 0.36, 40]} />
        <meshBasicMaterial color={dark ? '#a9c1ff' : '#3a5fa8'} transparent opacity={0.55} depthWrite={false} depthTest={false} />
      </mesh>
      {mine && <MineCandle m={{ ...mine, clay: mineClay }} h={mineH} reduce={reduce} />}
      {layout.map((l) => <Candle key={l.bar.key} {...l} reduce={reduce} onHover={onHover} onPick={pick} tag={!diving} on={active?.key === l.bar.key} unit={unit} />)}
      {!compact && layout.map((l) => <Label key={l.bar.key} text={l.bar.label} x={l.x} dark={dark} on={active?.key === l.bar.key} fill={(CLAY as Record<string, string>)[l.bar.clay] ?? CLAY.grey} />)}
      {/* jury 25: the cat stood inside a candle kneaded at the right end; it now comes to sit beside it (above) */}
      {/* jury 27: walking over to every kneaded candle it sat in front of it; it only moves when the candle takes its spot */}
      {/* owner 12/03: one coin, the crown over the candle with the most work (or the one that just grew) */}
      <Coin to={(() => {
        const k = lookAt ?? layout.reduce<(typeof layout)[number] | null>((a, l) => (l.bar.count > (a?.bar.count ?? 0) ? l : a), null)?.bar.key;
        const l = layout.find((x) => x.bar.key === k);
        if (!l || !l.bar.count) return null;
        // over the wick tip; when that candle is picked it rises 0.28 and shows its tag, so the coin goes over the tag
        const top = l.base + 0.45 + l.bar.count * 0.16 + 0.7 + (active?.key === l.bar.key ? 1.3 : 0);
        return [l.x, top + 0.38, 0] as [number, number, number];
      })()} reduce={reduce} onFlip={() => onToy('coin')} />
      <Cat homeX={compact ? 3.3 : 4.0} onPet={() => onToy('cat')} dark={dark} reduce={reduce} targetX={(() => { const k = active?.key ?? lookAt; return k ? layout.find((l) => l.bar.key === k)?.x ?? null : mine && mine.x > 3.4 ? mine.x - 1.1 : null; })()} targetZ={!(active?.key ?? lookAt) && mine && mine.x > 3.4 ? mine.z : null} />
    </group>
  );
}

const DAY_SKY = new Color('#ffffff'), NIGHT_SKY = new Color('#8796c4');
const DAY_GROUND = new Color('#b9c6d8'), NIGHT_GROUND = new Color('#252c40');
const SUNLIGHT = new Color('#ffffff'), MOONLIGHT = new Color('#a9bbff');
/** Day: soft white sky light. Night: a dim blue sky and a cool moon, so the lit candles and lamps carry the board. */
function Sky() {
  const hemi = useRef<HemisphereLight>(null);
  useFrame(() => {
    const n = Math.max(0, nite.v), h = hemi.current;
    if (!h) return;
    h.color.copy(DAY_SKY).lerp(NIGHT_SKY, n);
    h.groundColor.copy(DAY_GROUND).lerp(NIGHT_GROUND, n);
    h.intensity = 1.6 - n * 0.8;
    const d = h.parent?.children.find((c) => (c as DirectionalLight).isDirectionalLight) as DirectionalLight | undefined;
    if (d) { d.color.copy(SUNLIGHT).lerp(MOONLIGHT, n); d.intensity = 2.4 - n * 1.3; }
  });
  return <hemisphereLight ref={hemi} args={['#ffffff', '#b9c6d8', 1.6]} />;
}

export default function KlineScene({ bars, visible, reduce, active, onHover, onDive, onToy, lookAt = null, unit = '', mineClay = null, onMine = () => {}, kneadReq = 0 }: { kneadReq?: number; unit?: string; bars: Bar[]; visible: boolean; reduce: boolean; active: Bar | null; onHover: (b: Bar | null) => void; onDive: (b: Bar, at: { x: number; y: number }) => void; onToy: (what: 'coin' | 'cat') => void; lookAt?: string | null; mineClay?: string | null; onMine?: (made: boolean) => void }) {
  const dark = useDark();
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 1.75]}
      frameloop={visible ? 'always' : 'never'}
      camera={{ position: [7.9, 6.6, 12.4], fov: 27 }}
      onCreated={({ camera, gl }) => {
        camera.lookAt(0.35, 1.1, 0);
        // tell the static clay picture underneath to fade out now that the canvas is live
        gl.domElement.closest('[data-kline]')?.setAttribute('data-live', '');
        // the clay picture underneath (role=img, labelled) stays in the a11y tree; the canvas is its moving twin
        gl.domElement.setAttribute('aria-hidden', 'true');
      }}
      gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
    >
      <Sky />
      <directionalLight
        position={[5, 9, 6]}
        intensity={2.4}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-radius={6}
        shadow-bias={-0.0005}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
      />
      <Lens />
      <World bars={bars} reduce={reduce} onHover={onHover} onDive={onDive} mineClay={mineClay} onMine={onMine} kneadReq={kneadReq} active={active} dark={dark} onToy={onToy} lookAt={lookAt} unit={unit} />
    </Canvas>
  );
}
