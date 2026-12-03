import { useFrame, useLoader } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { MathUtils, Vector3, type Group, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/** 侯威華 / Wei-Hua Hou: modelled in Blender (scripts/blender/wei-hua-hou.py → public/models/wei-hua-hou.glb).
    Bowl cut with a centre parting, navy blazer over a white tee, white running shoes, and his white sporty scooter.
    On a tap (and every so often on his own) he hops on, his sunglasses drop on, and the scooter drifts a full turn
    on its front wheel, tyre smoke and all, then he hops back off. Shelf and walk scenes show him without the scooter. */
const URL = '/models/wei-hua-hou.glb';

/** Taps from the page reach the figure through this shared object (performance clock, seconds). */
export const whTap = { at: -99 };
export function tapWh() {
  const now = performance.now() / 1000;
  if (now - whTap.at > RIDE) whTap.at = now;
}

const RIDE = 5.2; // hop on 0–0.7, drift 0.8–3.4, settle, hop off 4.4–5.2
const AUTO = 14; // he goes for a spin on his own every 14 s
const smooth = (a: number, b: number, t: number) => { const x = MathUtils.clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

// rider standing beside the parked scooter; where he sits on it (scooter space)
const STAND = new Vector3(-0.95, 0, 0.25);
const PARK = { x: 1.05, z: -0.35, yaw: -0.65 };
const SEAT = new Vector3(0, 0.92, -0.36);
const FRONT = new Vector3(0, 0, 0.7); // front axle: the drift pivots here
const PUFFS = 10;

export default function WeiHua({ reduce, scooter = true }: { reduce: boolean; scooter?: boolean }) {
  const gltf = useLoader(GLTFLoader, URL, (l) => { l.setMeshoptDecoder(MeshoptDecoder); });
  const { rider, bike, parts } = useMemo(() => {
    const root = gltf.scene.clone(true);
    const get = (n: string) => root.getObjectByName(n) as Object3D;
    root.traverse((o) => { if ((o as Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const r = get('rider'), b = get('scooter');
    const p = { armL: get('armL'), armR: get('armR'), eyes: get('eyes'), shades: get('shades'), steer: get('steer'), wheelF: get('wheelF'), wheelR: get('wheelR') };
    p.shades.scale.setScalar(0.001);
    return { rider: r, bike: b, parts: p };
  }, [gltf]);
  const bikeG = useRef<Group>(null);
  const riderG = useRef<Group>(null);
  const puffs = useRef<(Mesh | null)[]>([]);
  const puffT = useRef<number[]>(Array(PUFFS).fill(-9));
  const next = useRef(0);
  const t0 = useRef(performance.now() / 1000 - AUTO + 3); // first spin ~3 s after he appears
  const tmp = useMemo(() => ({ v: new Vector3(), w: new Vector3() }), []);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    const now = performance.now() / 1000;
    const pin = (globalThis as { __whT?: number }).__whT; // pins the ride clock, for filming and tests
    if (parts.eyes) parts.eyes.scale.y = now % 3.7 < 0.13 ? 0.15 : 1; // blink
    if (!scooter || reduce || !bikeG.current || !riderG.current) return;
    // a ride runs from a tap, or on its own every AUTO seconds
    if (now - whTap.at > RIDE && now - t0.current > AUTO) { whTap.at = now; t0.current = now; }
    const t = typeof pin === 'number' ? pin : now - whTap.at;
    const riding = t >= 0 && t < RIDE;
    const on = riding ? smooth(0, 0.7, t) * (1 - smooth(4.4, 5.1, t)) : 0; // 0 standing → 1 seated
    // drift: one full turn about the front wheel, the rear swinging out, eased in and out
    const turn = riding ? smooth(0.8, 3.4, t) : 0;
    const yaw = PARK.yaw - turn * Math.PI * 2;
    const spinning = riding && t > 0.8 && t < 3.4;
    const lean = spinning ? Math.sin(Math.PI * (t - 0.8) / 2.6) * 0.22 : 0;
    const b = bikeG.current;
    // the front axle stays put; the scooter turns about it
    const pivot = tmp.v.set(PARK.x, 0, PARK.z).add(tmp.w.copy(FRONT).applyAxisAngle(new Vector3(0, 1, 0), PARK.yaw));
    b.rotation.set(0, yaw, lean);
    const back = tmp.w.copy(FRONT).negate().applyAxisAngle(new Vector3(0, 1, 0), yaw);
    b.position.set(pivot.x + back.x, 0, pivot.z + back.z);
    parts.steer.rotation.y = spinning ? Math.sin(Math.PI * (t - 0.8) / 2.6) * 0.5 : 0; // counter-steer
    parts.wheelR.rotation.x -= (spinning ? 22 : 0) * dt;
    parts.wheelF.rotation.x -= (spinning ? 8 : 0) * dt;
    // tyre smoke from the rear wheel while it slides
    if (spinning && Math.floor(t * 12) !== Math.floor((t - dt) * 12)) {
      const i = next.current++ % PUFFS;
      const m = puffs.current[i];
      if (m) { const rear = tmp.w.set(0, 0.25, -0.75).applyAxisAngle(new Vector3(0, 1, 0), yaw); m.position.set(b.position.x + rear.x, 0.25, b.position.z + rear.z); puffT.current[i] = now; }
    }
    puffs.current.forEach((m, i) => {
      if (!m) return;
      const age = now - puffT.current[i];
      const alive = age >= 0 && age < 0.9;
      m.visible = alive;
      if (!alive) return;
      m.scale.setScalar(0.1 + age * 0.32);
      m.position.y += dt * 0.5;
      (m.material as MeshStandardMaterial).opacity = 0.35 * (1 - age / 0.9);
    });

    // rider: hop arc from his spot to the seat; seated, he rides along with the scooter
    const r = riderG.current;
    const seat = tmp.w.copy(SEAT).applyAxisAngle(new Vector3(0, 1, 0), b.rotation.y).add(b.position);
    r.position.lerpVectors(STAND, seat, on);
    r.position.y += Math.sin(Math.PI * on) * (riding && (t < 0.7 || t > 4.4) ? 0.9 : 0);
    r.rotation.set(0, MathUtils.lerp(-0.15, b.rotation.y, on), lean * on);
    r.scale.setScalar(1 - 0.22 * on); // a little smaller in the saddle, so he fits the scooter
    // hands to the grips, shades on while he rides (they drop in from above)
    const reach = -1.25 * on;
    parts.armL.rotation.x = reach; parts.armR.rotation.x = reach; // swings the arm forward
    const glasses = riding ? smooth(0.5, 0.9, t) * (1 - smooth(4.6, 5.0, t)) : 0;
    parts.shades.scale.setScalar(Math.max(0.001, glasses));
    parts.shades.position.y = 1.25 + (1 - glasses) * 0.5;
  });

  if (!scooter) return <primitive object={rider} />;
  return (
    <group>
      <group ref={riderG} position={STAND.toArray()} rotation={[0, -0.15, 0]}><primitive object={rider} /></group>
      <group ref={bikeG} position={[PARK.x, 0, PARK.z]} rotation={[0, PARK.yaw, 0]}><primitive object={bike} /></group>
      {Array.from({ length: PUFFS }, (_, i) => (
        <mesh key={i} ref={(m) => { puffs.current[i] = m; }} visible={false}>
          <sphereGeometry args={[1, 12, 8]} />
          <meshStandardMaterial color="#f4f5f7" roughness={1} transparent opacity={0} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}
