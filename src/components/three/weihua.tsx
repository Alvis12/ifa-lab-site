import { useFrame, useLoader } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { Euler, MathUtils, Vector3, type Group, type Mesh, type MeshBasicMaterial, type MeshStandardMaterial, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/** 侯威華 / Wei-Hua Hou: modelled in Blender (scripts/blender/wei-hua-hou.py → public/models/wei-hua-hou.glb).
    A tall bowl cut with a centre parting, a black riding suit with white sides and red piping that matches his white sporty scooter.
    On a tap (and every so often on his own) he hops on, his sunglasses drop on, he pulls away with the front wheel up
    and rides out of the picture, comes back in from behind, and stops with a full-turn drift about the front wheel:
    sparks off the rear, tyre smoke, a black skid ring left on the ground. Then he hops off.
    Shelf and walk scenes show him without the bike. */
const URL = '/models/wei-hua-hou.glb';

/** Taps from the page reach the figure through this shared object (performance clock, seconds). */
export const whTap = { at: -99 };
export function tapWh() {
  const now = performance.now() / 1000;
  if (now - whTap.at > RIDE) whTap.at = now;
}

// the ride, in seconds: hop on, pull away and out, (off screen), back in from behind, drift, settle, hop off
const T = { on: 0.7, go: 0.85, out: 1.9, back: 2.3, in: 3.2, drift: 5.0, off: 5.5, end: 6.3 };
const RIDE = T.end;
const AUTO = 15; // he goes for a ride on his own every 15 s
const smooth = (a: number, b: number, t: number) => { const x = MathUtils.clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const easeIn = (a: number, b: number, t: number) => { const x = MathUtils.clamp((t - a) / (b - a), 0, 1); return x * x; };
const easeOut = (a: number, b: number, t: number) => { const x = MathUtils.clamp((t - a) / (b - a), 0, 1); return 1 - (1 - x) * (1 - x); };

const UP = new Vector3(0, 1, 0);
// rider standing beside the parked bike; where he sits on it (bike space); the bike faces +Z in its own space
const STAND = new Vector3(-1.05, 0, 0.3);
const PARK = { x: 0.9, z: -0.3, yaw: -0.7 };
const SEAT = new Vector3(0, 1.08, -0.22);
const FRONT = new Vector3(0, 0, 0.86); // front axle: the drift pivots here
const REAR = new Vector3(0, 0, -0.86);
const fwd = (yaw: number) => new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
const PUFFS = 12, SPARKS = 36, MARKS = 110;

export default function WeiHua({ reduce, scooter = true }: { reduce: boolean; scooter?: boolean }) {
  const gltf = useLoader(GLTFLoader, URL, (l) => { l.setMeshoptDecoder(MeshoptDecoder); });
  const { rider, bike, parts } = useMemo(() => {
    const root = gltf.scene.clone(true);
    const get = (n: string) => root.getObjectByName(n) as Object3D;
    root.traverse((o) => { if ((o as Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const p = { armL: get('armL'), armR: get('armR'), eyes: get('eyes'), shades: get('shades'), steer: get('steer'), wheelF: get('wheelF'), wheelR: get('wheelR') };
    p.shades.scale.setScalar(0.001);
    return { rider: get('rider'), bike: get('scooter'), parts: p };
  }, [gltf]);
  const bikeG = useRef<Group>(null);
  const riderG = useRef<Group>(null);
  const puffs = useRef<(Mesh | null)[]>([]);
  const sparks = useRef<(Mesh | null)[]>([]);
  const marks = useRef<(Mesh | null)[]>([]);
  const fx = useRef({ puff: Array(PUFFS).fill(-9), spark: Array.from({ length: SPARKS }, () => ({ t: -9, v: new Vector3() })), mark: Array(MARKS).fill(-9), n: [0, 0, 0], last: 0 });
  const auto = useRef(performance.now() / 1000 - AUTO + 3); // first ride ~3 s after he appears
  const v = useMemo(() => ({ a: new Vector3(), b: new Vector3(), e: new Euler(0, 0, 0, 'YXZ') }), []);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    const now = performance.now() / 1000;
    if (parts.eyes) parts.eyes.scale.y = now % 3.7 < 0.13 ? 0.15 : 1; // blink
    if (!scooter || reduce || !bikeG.current || !riderG.current) return;
    if (now - whTap.at > RIDE && now - auto.current > AUTO) { whTap.at = now; auto.current = now; }
    const pin = (globalThis as { __whT?: number }).__whT; // pins the ride clock, for filming and tests
    const t = typeof pin === 'number' ? pin : now - whTap.at;
    const riding = t >= 0 && t < RIDE;
    const b = bikeG.current;

    // ---- where the bike is
    let yaw = PARK.yaw, lean = 0, pitch = 0, steer = 0, spinR = 0, drifting = false;
    const pos = v.a.set(PARK.x, 0, PARK.z);
    if (riding && t >= T.go && t < T.back) {
      // pulls away, front wheel up, and accelerates out of the picture
      pos.addScaledVector(fwd(PARK.yaw), easeIn(T.go, T.out, t) * 9);
      pitch = -Math.sin(Math.PI * smooth(T.go, T.go + 0.8, t)) * 0.32; // a short wheelie
      spinR = 18;
    } else if (riding && t >= T.back && t < T.in) {
      // comes back in from behind on the same line, braking, so the drift starts right where he parked
      pos.addScaledVector(fwd(PARK.yaw), -(1 - easeOut(T.back, T.in, t)) * 10);
      spinR = 14 * (1 - easeOut(T.back, T.in, t)) + 6;
    } else if (riding && t >= T.in && t < T.drift) {
      // a full turn about the front wheel, the rear swinging out
      yaw = PARK.yaw - smooth(T.in, T.drift, t) * Math.PI * 2;
      const pivot = v.b.copy(FRONT).applyAxisAngle(UP, PARK.yaw).add(pos);
      pos.copy(pivot).sub(v.b.copy(FRONT).applyAxisAngle(UP, yaw));
      const s = Math.sin(Math.PI * (t - T.in) / (T.drift - T.in));
      lean = s * 0.3;
      steer = s * 0.55; // counter-steer
      spinR = 24 * s;
      drifting = s > 0.15;
    }
    b.position.copy(pos);
    v.e.set(pitch, yaw, lean);
    b.rotation.copy(v.e);
    if (pitch) b.position.y = Math.sin(-pitch) * 0.86; // a wheelie pivots about the rear axle: the bike lifts
    parts.steer.rotation.y = steer;
    parts.wheelR.rotation.x += spinR * dt;
    parts.wheelF.rotation.x += spinR * 0.9 * dt;

    // ---- effects at the rear wheel while it slides
    const f = fx.current;
    const rear = v.b.copy(REAR).applyAxisAngle(UP, yaw).add(b.position);
    if (drifting) {
      // a skid mark every frame (they overlap into one dark ring)
      const i = f.n[2]++ % MARKS; const m = marks.current[i];
      if (m) { m.position.set(rear.x, 0.006, rear.z); m.rotation.set(-Math.PI / 2, 0, yaw + Math.PI / 2); f.mark[i] = now; }
    }
    if (drifting && now - f.last > 1 / 30) {
      f.last = now;
      for (let j = 0; j < 2; j++) {
        const k = f.n[1]++ % SPARKS; const sp = sparks.current[k];
        if (sp) {
          sp.position.set(rear.x, 0.06, rear.z);
          const out = fwd(yaw + Math.PI / 2 + (Math.random() - 0.5) * 1.2);
          f.spark[k].v.set(out.x * (2 + Math.random() * 2), 1.2 + Math.random() * 1.8, out.z * (2 + Math.random() * 2));
          f.spark[k].t = now;
        }
      }
      if (Math.random() < 0.4) { const k = f.n[0]++ % PUFFS; const p = puffs.current[k]; if (p) { p.position.set(rear.x, 0.25, rear.z); f.puff[k] = now; } }
    }
    sparks.current.forEach((sp, i) => {
      if (!sp) return;
      const age = now - f.spark[i].t, alive = age >= 0 && age < 0.45;
      sp.visible = alive;
      if (!alive) return;
      f.spark[i].v.y -= 9 * dt;
      sp.position.addScaledVector(f.spark[i].v, dt);
      if (sp.position.y < 0.02) { sp.position.y = 0.02; f.spark[i].v.y *= -0.4; }
      sp.scale.setScalar(1 - age / 0.45);
    });
    puffs.current.forEach((p, i) => {
      if (!p) return;
      const age = now - f.puff[i], alive = age >= 0 && age < 1;
      p.visible = alive;
      if (!alive) return;
      p.scale.setScalar(0.08 + age * 0.22);
      p.position.y += dt * 0.4;
      (p.material as MeshStandardMaterial).opacity = 0.28 * (1 - age);
    });
    // skid marks stay a while, then fade
    marks.current.forEach((m, i) => {
      if (!m) return;
      const age = now - f.mark[i], alive = age >= 0 && age < 6;
      m.visible = alive;
      if (alive) (m.material as MeshBasicMaterial).opacity = 0.45 * (1 - smooth(3.5, 6, age));
    });

    // ---- rider: hop arc from his spot to the seat; seated, he rides along leaning into the bars
    const on = riding ? smooth(0, T.on, t) * (1 - smooth(T.off, T.end - 0.1, t)) : 0;
    const r = riderG.current;
    const seat = v.b.copy(SEAT).applyEuler(v.e).add(b.position);
    r.position.lerpVectors(STAND, seat, on);
    r.position.y += Math.sin(Math.PI * on) * (riding && (t < T.on || t > T.off) ? 1.0 : 0);
    r.rotation.set(on * (0.32 + pitch), MathUtils.lerp(-0.15, yaw, on), lean * on, 'YXZ');
    r.scale.setScalar(1 - 0.28 * on); // a little smaller in the saddle, so he fits the bike
    const reach = -1.35 * on;
    parts.armL.rotation.x = reach; parts.armR.rotation.x = reach;
    const glasses = riding ? smooth(0.45, 0.85, t) * (1 - smooth(T.off + 0.2, T.end - 0.2, t)) : 0;
    parts.shades.scale.setScalar(Math.max(0.001, glasses));
    parts.shades.position.y = 1.3 + (1 - glasses) * 0.5;
  });

  if (!scooter) return <primitive object={rider} />;
  return (
    <group>
      <group ref={riderG} position={STAND.toArray()} rotation={[0, -0.15, 0]}><primitive object={rider} /></group>
      <group ref={bikeG} position={[PARK.x, 0, PARK.z]} rotation={[0, PARK.yaw, 0]}><primitive object={bike} /></group>
      {Array.from({ length: MARKS }, (_, i) => (
        <mesh key={`m${i}`} ref={(m) => { marks.current[i] = m; }} visible={false} renderOrder={-1}>
          <planeGeometry args={[0.18, 0.26]} />
          <meshBasicMaterial color="#1b1c20" transparent opacity={0} depthWrite={false} />
        </mesh>
      ))}
      {Array.from({ length: SPARKS }, (_, i) => (
        <mesh key={`s${i}`} ref={(m) => { sparks.current[i] = m; }} visible={false}>
          <sphereGeometry args={[0.035, 6, 4]} />
          <meshBasicMaterial color="#ffb347" toneMapped={false} />
        </mesh>
      ))}
      {Array.from({ length: PUFFS }, (_, i) => (
        <mesh key={`p${i}`} ref={(m) => { puffs.current[i] = m; }} visible={false}>
          <sphereGeometry args={[1, 12, 8]} />
          <meshStandardMaterial color="#f4f5f7" roughness={1} transparent opacity={0} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}
