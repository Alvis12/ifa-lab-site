import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, type RefObject } from 'react';
import { CanvasTexture, Color, DoubleSide, Vector2, Euler, MathUtils, SRGBColorSpace, Vector3, type Group, type Mesh, type MeshBasicMaterial, type MeshStandardMaterial } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BODY_Y, Face, R, surfaceZ } from './figure';

/** 陳昱斌 / Yu-Bin Chen: a racing driver in a full-face helmet, and his own GT3-class car, number 12.
    The livery is original (midnight-blue body, red sweep, white pinstripes), on the car and the helmet alike.
    On a tap (and every so often on his own) he hops in and his visor drops, the engine revs, the pit board in
    front of the car lifts, and he launches out of the pit box with wheelspin and smoke, laps round out of the
    picture, comes back in from behind and stops in the box; the board comes down and he hops out.
    Shelf and walk scenes show him without the car. Built from primitives, so there is no model file to load. */
export const YB = { skin: '#f1c9a5', navy: '#1f2a4d', red: '#d8343f', white: '#f4f5f7', dark: '#1b1e25', rim: '#cfd5dd', visor: '#151a24', glass: '#26324a', light: '#fff6d8', tail: '#ff4a4a' };

/** Taps from the page reach the figure through this shared object (performance clock, seconds). */
export const ybTap = { at: -99 };
export function tapYb() {
  const now = performance.now() / 1000;
  if (now - ybTap.at > RUN) ybTap.at = now;
}

// the run, in seconds: hop in, rev, board up, launch and out, (off screen), back in from behind, stop, board down, hop out
const T = { on: 0.7, rev: 0.8, lift: 1.45, go: 1.85, out: 2.8, back: 3.2, in: 4.4, down: 4.55, off: 5.0, end: 5.8 };
const RUN = T.end;
const AUTO = 15; // he goes out on his own every 15 s
const smooth = (a: number, b: number, t: number) => { const x = MathUtils.clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const easeIn = (a: number, b: number, t: number) => { const x = MathUtils.clamp((t - a) / (b - a), 0, 1); return x * x * x; };
const easeOut = (a: number, b: number, t: number) => { const x = MathUtils.clamp((t - a) / (b - a), 0, 1); return 1 - (1 - x) ** 3; };

const UP = new Vector3(0, 1, 0);
// the car faces +Z in its own space; where it is parked, where he stands, where he sits (car space)
const PARK = { x: 0.55, z: -0.75, yaw: 1.2 };
const STAND = new Vector3(-2.35, 0, 0.35);
const SEAT = new Vector3(0.28, 0.4, -0.25);
const IN_CAR = 0.42; // his scale in the seat
const REAR = [new Vector3(-0.86, 0, -1.4), new Vector3(0.86, 0, -1.4)];
const EXHAUST = [new Vector3(-0.35, 0.33, -2.25), new Vector3(0.35, 0.33, -2.25)];
const WHEELS: [number, number][] = [[-0.86, 1.4], [0.86, 1.4], [-0.86, -1.4], [0.86, -1.4]];
const fwd = (yaw: number) => new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
// the pit board: a post on the far side of the car's nose, its arm across the car's path
const NOSE = new Vector3(PARK.x, 0, PARK.z).addScaledVector(fwd(PARK.yaw), 2.85);
const POST = NOSE.clone().addScaledVector(fwd(PARK.yaw + Math.PI / 2), 1.3);
const PUFFS = 18, MARKS = 70;

/** "12" in a white roundel, drawn once into a texture (no font loader needed). */
function useRoundel() {
  return useMemo(() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = YB.white; g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.fill();
    g.strokeStyle = YB.red; g.lineWidth = 8; g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.stroke();
    g.fillStyle = YB.navy; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '800 68px system-ui, "Segoe UI", Arial, sans-serif';
    g.fillText('12', 64, 69);
    const tex = new CanvasTexture(c); tex.colorSpace = SRGBColorSpace; tex.anisotropy = 4;
    return tex;
  }, []);
}

// gumdrop outline at height y (x radius), used to wrap the suit
const bodyX = (y: number) => R[0] * Math.sqrt(Math.max(0, 1 - ((y - BODY_Y) / R[1]) ** 2));
const SUIT_TOP = 0.86;
const SUIT: Vector2[] = [new Vector2(0, 0)];
for (let i = 0; i <= 16; i++) { const y = (SUIT_TOP * i) / 16; SUIT.push(new Vector2(bodyX(y) * 1.03 + 0.002, y)); }

const clay = (c: string, rough = 0.62) => <meshStandardMaterial color={c} roughness={rough} />;

/** The driver: the gumdrop in a navy race suit with a red-and-white belt and the number on his chest,
    a full-face helmet in the car's livery, and a visor (`visor` is a ref so the run can raise and lower it). */
function Driver({ visor, roundel }: { visor?: RefObject<Group | null>; roundel: CanvasTexture }) {
  const shell: [number, number, number] = [R[0] * 1.06, R[1] * 1.05, R[2] * 1.08];
  const gap = 1.25; // the eye opening, in radians round the front
  const front = Math.PI / 2; // three's sphere: phi = π/2 is +Z
  const suit = SUIT;
  return (
    <group>
      {/* the gumdrop in skin clay; the race suit wraps its lower part */}
      <mesh position={[0, BODY_Y, 0]} scale={R} castShadow>
        <sphereGeometry args={[1, 48, 36]} />
        {clay(YB.skin, 0.88)}
      </mesh>
      <mesh castShadow>
        <latheGeometry args={[suit, 48]} />
        {clay(YB.navy, 0.7)}
      </mesh>
      <mesh position={[0, 0.48, 0]} scale={[1, 0.1, 1]}>
        <sphereGeometry args={[bodyX(0.48) * 1.06, 40, 12]} />
        {clay(YB.red, 0.7)}
      </mesh>
      <mesh position={[0, 0.6, 0]} scale={[1, 0.03, 1]}>
        <sphereGeometry args={[bodyX(0.6) * 1.06, 40, 8]} />
        {clay(YB.white, 0.7)}
      </mesh>
      <mesh position={[0.4, 0.72, surfaceZ(0.4, 0.72) * 1.03 + 0.035]} rotation={[-0.3, 0.42, 0]}>
        <circleGeometry args={[0.15, 28]} />
        <meshStandardMaterial map={roundel} roughness={0.7} />
      </mesh>
      <Face placeholder={false} reduce={false} />
      {/* helmet: crown, a band with the eye opening in front, chin bar; all on one shell round the head */}
      <group position={[0, BODY_Y, 0]} scale={shell}>
        <mesh castShadow>
          <sphereGeometry args={[1, 48, 20, 0, Math.PI * 2, 0, 1.2]} />
          {clay(YB.navy, 0.45)}
        </mesh>
        <mesh castShadow>
          <sphereGeometry args={[1, 48, 8, front + gap / 2, Math.PI * 2 - gap, 1.2, 0.33]} />
          {clay(YB.navy, 0.45)}
        </mesh>
        <mesh castShadow>
          <sphereGeometry args={[1, 48, 10, 0, Math.PI * 2, 1.53, 0.27]} />
          {clay(YB.navy, 0.45)}
        </mesh>
        {/* a red stripe over the crown, front to back, with a white pinstripe either side */}
        {[front, front + Math.PI].map((c) => {
          const down = c === front ? 1.12 : 1.7; // in front it stops above the eye opening
          return [[0, 0.2, YB.red], [0.15, 0.04, YB.white], [-0.15, 0.04, YB.white]].map(([o, w, col]) => (
            <mesh key={`${c}${o}`}>
              <sphereGeometry args={[1.012, 4, 24, c + (o as number) - (w as number) / 2, w as number, 0.02, down]} />
              {clay(col as string, 0.45)}
            </mesh>
          ));
        })}
        {/* red rim round the opening, so the face reads as framed */}
        <mesh>
          <sphereGeometry args={[1.014, 48, 2, 0, Math.PI * 2, 1.51, 0.05]} />
          {clay(YB.red, 0.45)}
        </mesh>
        {/* visor: same shell, a little proud; rotates about the head's centre to slide up over the crown */}
        <group ref={visor}>
          <mesh>
            <sphereGeometry args={[1.03, 32, 8, front - gap / 2 - 0.08, gap + 0.16, 1.17, 0.4]} />
            <meshStandardMaterial color={YB.visor} roughness={0.12} metalness={0.35} side={DoubleSide} />
          </mesh>
        </group>
      </group>
      {/* small spoiler on the back of the helmet */}
      <mesh position={[0, 2.08, -0.62]} rotation={[0.5, 0, 0]} castShadow>
        <primitive object={new RoundedBoxGeometry(0.62, 0.08, 0.22, 2, 0.035)} attach="geometry" />
        {clay(YB.red, 0.45)}
      </mesh>
      {/* boots */}
      {[-0.42, 0.42].map((x) => (
        <mesh key={x} position={[x, 0.1, 0.2]} scale={[1, 0.55, 1.2]} castShadow>
          <sphereGeometry args={[0.24, 20, 14]} />
          {clay(YB.dark, 0.8)}
        </mesh>
      ))}
    </group>
  );
}

/** The car: a toy GT3-class coupé, wide arches, splitter, big rear wing, the number on the doors and bonnet. */
function Car({ wheels, roundel }: { wheels: RefObject<(Group | null)[]>; roundel: CanvasTexture }) {
  const g = useMemo(() => ({
    floor: new RoundedBoxGeometry(1.86, 0.3, 4.25, 3, 0.12),
    body: new RoundedBoxGeometry(1.8, 0.52, 4.35, 4, 0.22),
    band: new RoundedBoxGeometry(1.83, 0.12, 4.39, 3, 0.05),
    pin: new RoundedBoxGeometry(1.825, 0.03, 4.38, 2, 0.012),
    cabin: new RoundedBoxGeometry(1.46, 0.6, 1.95, 4, 0.26),
    roof: new RoundedBoxGeometry(1.2, 0.07, 1.25, 2, 0.03),
    wing: new RoundedBoxGeometry(2.0, 0.07, 0.44, 2, 0.03),
    plate: new RoundedBoxGeometry(0.05, 0.34, 0.5, 2, 0.02),
    stay: new RoundedBoxGeometry(0.06, 0.42, 0.14, 2, 0.02),
    splitter: new RoundedBoxGeometry(1.96, 0.05, 0.36, 2, 0.02),
    diffuser: new RoundedBoxGeometry(1.7, 0.2, 0.2, 2, 0.05),
    tail: new RoundedBoxGeometry(1.5, 0.07, 0.05, 2, 0.02),
    mirror: new RoundedBoxGeometry(0.2, 0.1, 0.08, 2, 0.03),
  }), []);
  return (
    <group>
      <mesh geometry={g.floor} position={[0, 0.34, 0]} castShadow>{clay(YB.dark, 0.8)}</mesh>
      <mesh geometry={g.body} position={[0, 0.66, 0]} castShadow>{clay(YB.navy, 0.5)}</mesh>
      {/* wide arches over each wheel */}
      {WHEELS.map(([x, z]) => (
        <mesh key={`${x}${z}`} position={[x * 1.02, 0.74, z]} scale={[0.36, 0.3, 0.74]} castShadow>
          <sphereGeometry args={[1, 28, 18]} />
          {clay(YB.navy, 0.5)}
        </mesh>
      ))}
      {/* bonnet hump and nose */}
      <mesh position={[0, 0.82, 1.35]} scale={[0.62, 0.14, 0.75]}>
        <sphereGeometry args={[1, 28, 14]} />
        {clay(YB.navy, 0.5)}
      </mesh>
      {/* livery: a red band all round with a white pinstripe above it */}
      <mesh geometry={g.band} position={[0, 0.58, 0]}>{clay(YB.red, 0.5)}</mesh>
      <mesh geometry={g.pin} position={[0, 0.69, 0]}>{clay(YB.white, 0.5)}</mesh>
      {WHEELS.map(([x, z]) => (
        <mesh key={`r${x}${z}`} position={[x * 1.02 + Math.sign(x) * 0.012, 0.74, z]} scale={[0.36, 0.3, 0.74]}>
          <sphereGeometry args={[1.005, 28, 18, 0, Math.PI * 2, 1.45, 0.26]} />
          {clay(YB.red, 0.5)}
        </mesh>
      ))}
      {/* cabin: tinted glass (he shows through it) under a navy roof with a red stripe */}
      <mesh geometry={g.cabin} position={[0, 1.12, -0.25]}>
        <meshStandardMaterial color={YB.glass} roughness={0.08} metalness={0.25} transparent opacity={0.42} depthWrite={false} />
      </mesh>
      <mesh geometry={g.roof} position={[0, 1.42, -0.32]} castShadow>{clay(YB.navy, 0.5)}</mesh>
      <mesh position={[0, 1.462, -0.32]}><boxGeometry args={[0.26, 0.01, 1.2]} />{clay(YB.red, 0.5)}</mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} geometry={g.mirror} position={[s * 0.82, 1.0, 0.62]} castShadow>{clay(YB.navy, 0.5)}</mesh>
      ))}
      {/* number 12 on both doors and the bonnet */}
      {[-1, 1].map((s) => (
        <mesh key={`n${s}`} position={[s * 0.918, 0.82, -0.1]} rotation={[0, s * Math.PI / 2, 0]}>
          <circleGeometry args={[0.23, 32]} />
          <meshStandardMaterial map={roundel} roughness={0.6} />
        </mesh>
      ))}
      <mesh position={[0, 0.965, 1.25]} rotation={[-Math.PI / 2 + 0.1, 0, 0]}>
        <circleGeometry args={[0.26, 32]} />
        <meshStandardMaterial map={roundel} roughness={0.6} />
      </mesh>
      {/* aero: splitter, diffuser, rear wing on two stays with end plates */}
      <mesh geometry={g.splitter} position={[0, 0.2, 2.12]}>{clay(YB.dark, 0.8)}</mesh>
      <mesh geometry={g.diffuser} position={[0, 0.3, -2.14]}>{clay(YB.dark, 0.8)}</mesh>
      {[-0.42, 0.42].map((x) => <mesh key={x} geometry={g.stay} position={[x, 1.1, -1.92]}>{clay(YB.dark, 0.8)}</mesh>)}
      <mesh geometry={g.wing} position={[0, 1.34, -1.98]} rotation={[0.08, 0, 0]} castShadow>{clay(YB.red, 0.5)}</mesh>
      {[-1, 1].map((s) => <mesh key={`p${s}`} geometry={g.plate} position={[s * 1.0, 1.3, -1.98]} castShadow>{clay(YB.navy, 0.5)}</mesh>)}
      {/* lights and exhausts */}
      {[-0.58, 0.58].map((x) => (
        <mesh key={`h${x}`} position={[x, 0.76, 2.17]} scale={[0.24, 0.07, 0.06]}>
          <sphereGeometry args={[1, 20, 10]} />
          <meshStandardMaterial color={YB.light} emissive={YB.light} emissiveIntensity={0.5} roughness={0.3} />
        </mesh>
      ))}
      <mesh geometry={g.tail} position={[0, 0.84, -2.17]}>
        <meshStandardMaterial color={YB.tail} emissive={YB.tail} emissiveIntensity={0.6} roughness={0.3} />
      </mesh>
      {EXHAUST.map((e) => (
        <mesh key={e.x} position={e.toArray()} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.065, 0.065, 0.16, 14]} />
          <meshStandardMaterial color="#8a8f98" roughness={0.35} metalness={0.7} />
        </mesh>
      ))}
      {/* wheels: tyre, rim, five spokes so the spin shows */}
      {WHEELS.map(([x, z], i) => (
        <group key={`w${i}`} position={[x, 0.42, z]}>
          <group ref={(w) => { wheels.current[i] = w; }}>
            <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.42, 0.42, 0.36, 28]} />
              {clay('#23262d', 0.85)}
            </mesh>
            <mesh rotation={[0, 0, Math.PI / 2]} position={[Math.sign(x) * 0.012, 0, 0]}>
              <cylinderGeometry args={[0.25, 0.25, 0.362, 24]} />
              <meshStandardMaterial color={YB.rim} roughness={0.3} metalness={0.6} />
            </mesh>
            {[0, 1, 2, 3, 4].map((k) => (
              <mesh key={k} position={[Math.sign(x) * 0.186, 0, 0]} rotation={[(k * Math.PI * 2) / 5, 0, 0]}>
                <boxGeometry args={[0.02, 0.4, 0.06]} />
                {clay(YB.dark, 0.6)}
              </mesh>
            ))}
          </group>
        </group>
      ))}
    </group>
  );
}

/** The pit board: a post with an arm that swings up; the round board on its end turns from red to green. */
function PitBoard({ arm, face }: { arm: RefObject<Group | null>; face: RefObject<Mesh | null> }) {
  const toward = fwd(PARK.yaw - Math.PI / 2); // the arm reaches across the car's path, toward the camera side
  const yaw = Math.atan2(toward.x, toward.z) - Math.PI / 2;
  return (
    <group position={[POST.x, 0, POST.z]} rotation={[0, yaw, 0]}>
      <mesh position={[0, 0.03, 0]}><cylinderGeometry args={[0.22, 0.26, 0.06, 20]} />{clay(YB.dark, 0.8)}</mesh>
      <mesh position={[0, 0.5, 0]} castShadow><cylinderGeometry args={[0.06, 0.07, 1.0, 14]} />{clay(YB.white, 0.6)}</mesh>
      <group ref={arm} position={[0, 0.98, 0]}>
        <mesh position={[1.1, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.035, 0.035, 2.2, 10]} />
          {clay(YB.white, 0.6)}
        </mesh>
        {[0.45, 1.05, 1.65].map((x) => (
          <mesh key={x} position={[x, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.04, 0.04, 0.26, 10]} />
            {clay(YB.red, 0.6)}
          </mesh>
        ))}
        <group position={[2.25, 0, 0]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.3, 0.3, 0.05, 32]} />
            {clay(YB.white, 0.6)}
          </mesh>
          <mesh ref={face} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.24, 0.24, 0.07, 32]} />
            <meshStandardMaterial color={YB.red} emissive={YB.red} emissiveIntensity={0.15} roughness={0.5} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

const STOP = new Color(YB.red), GO = new Color('#2e9d6e');

export default function YuBin({ reduce, car = true }: { reduce: boolean; car?: boolean }) {
  const roundel = useRoundel();
  const carG = useRef<Group>(null);
  const body = useRef<Group>(null);
  const driverG = useRef<Group>(null);
  const visor = useRef<Group>(null);
  const wheels = useRef<(Group | null)[]>([]);
  const arm = useRef<Group>(null);
  const face = useRef<Mesh>(null);
  const puffs = useRef<(Mesh | null)[]>([]);
  const marks = useRef<(Mesh | null)[]>([]);
  const fx = useRef({ puff: Array.from({ length: PUFFS }, () => ({ t: -9, size: 0.1, rise: 0.4, op: 0.3 })), mark: Array(MARKS).fill(-9), n: [0, 0], last: 0 });
  const auto = useRef(performance.now() / 1000 - AUTO + 3); // first run ~3 s after he appears
  const v = useMemo(() => ({ a: new Vector3(), b: new Vector3(), e: new Euler(0, 0, 0, 'YXZ'), stand: STAND.clone() }), []);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    const now = performance.now() / 1000;
    if (!car || reduce || !carG.current || !driverG.current) { if (visor.current) visor.current.rotation.x = -0.75; return; }
    if (now - ybTap.at > RUN && now - auto.current > AUTO) { ybTap.at = now; auto.current = now; }
    const pin = (globalThis as { __ybT?: number }).__ybT; // pins the run clock, for filming and tests
    const t = typeof pin === 'number' ? pin : now - ybTap.at;
    const running = t >= 0 && t < RUN;
    const c = carG.current;

    // ---- the car
    const dir = fwd(PARK.yaw);
    const pos = v.a.set(PARK.x, 0, PARK.z);
    let spin = 0, pitch = 0, roll = 0, bounce = 0, launch = false;
    const rev = running ? smooth(T.rev, T.rev + 0.3, t) * (1 - smooth(T.go - 0.05, T.go + 0.1, t)) : 0;
    if (rev > 0) {
      // engine up: the body shakes on its springs, rising with the revs
      const k = rev * (0.6 + 0.4 * smooth(T.lift, T.go, t));
      roll = Math.sin(now * 55) * 0.012 * k;
      bounce = Math.abs(Math.sin(now * 38)) * 0.02 * k;
      spin = 2 * k;
    }
    if (running && t >= T.go && t < T.back) {
      // launch: squat on the rear, wheelspin, accelerate out of the picture
      pos.addScaledVector(dir, easeIn(T.go, T.out, t) * 14);
      pitch = -Math.sin(Math.PI * smooth(T.go, T.go + 0.55, t)) * 0.06;
      spin = 40;
      launch = t < T.go + 0.45;
    } else if (running && t >= T.back && t < T.in) {
      // back in from behind on the same line, braking into the box
      const k = easeOut(T.back, T.in, t);
      pos.addScaledVector(dir, -(1 - k) * 14);
      pitch = Math.sin(Math.PI * smooth(T.in - 0.45, T.in, t)) * 0.035; // nose dips as it stops
      spin = 30 * (1 - k) + 2;
    }
    c.position.copy(pos);
    c.rotation.set(0, PARK.yaw, 0);
    if (body.current) { body.current.rotation.set(pitch, 0, roll); body.current.position.y = bounce; }
    wheels.current.forEach((w) => { if (w) w.rotation.x += spin * dt; });

    // ---- the pit board: up just before the launch, down once he is back in the box
    const up = running ? smooth(T.lift, T.lift + 0.35, t) * (1 - smooth(T.down, T.down + 0.4, t)) : 0;
    if (arm.current) arm.current.rotation.z = up * 1.45;
    if (face.current) {
      const m = face.current.material as MeshStandardMaterial;
      m.color.copy(STOP).lerp(GO, smooth(T.lift + 0.1, T.lift + 0.3, t) * (1 - smooth(T.down, T.down + 0.2, t)));
      m.emissive.copy(m.color);
    }

    // ---- effects: exhaust while it revs, smoke and two black lines off the rear tyres at the launch
    const f = fx.current;
    const emit = (p: Vector3, size: number, rise: number, op: number) => {
      const k = f.n[0]++ % PUFFS; const m = puffs.current[k];
      if (m) { m.position.copy(p); f.puff[k] = { t: now, size, rise, op }; }
    };
    if (rev > 0.2 && now - f.last > 0.12) {
      f.last = now;
      const e = EXHAUST[Math.random() < 0.5 ? 0 : 1];
      emit(v.b.copy(e).applyAxisAngle(UP, PARK.yaw).add(pos), 0.05, 0.5, 0.35);
    }
    if (launch) {
      REAR.forEach((r) => {
        const p = v.b.copy(r).applyAxisAngle(UP, PARK.yaw).add(pos);
        const i = f.n[1]++ % MARKS; const m = marks.current[i];
        if (m) { m.position.set(p.x, 0.006, p.z); m.rotation.set(-Math.PI / 2, 0, PARK.yaw); f.mark[i] = now; }
        if (Math.random() < 0.35) emit(p.setY(0.2), 0.12, 0.35, 0.3);
      });
    }
    puffs.current.forEach((p, i) => {
      if (!p) return;
      const s = f.puff[i], age = now - s.t, alive = age >= 0 && age < 1.1;
      p.visible = alive;
      if (!alive) return;
      p.scale.setScalar(s.size + age * (s.size * 2.2 + 0.12));
      p.position.y += dt * s.rise;
      (p.material as MeshStandardMaterial).opacity = s.op * (1 - age / 1.1);
    });
    marks.current.forEach((m, i) => {
      if (!m) return;
      const age = now - f.mark[i], alive = age >= 0 && age < 6;
      m.visible = alive;
      if (alive) (m.material as MeshBasicMaterial).opacity = 0.5 * (1 - smooth(3.5, 6, age));
    });

    // ---- the driver: hop arc from his spot into the seat, visor down; out again at the end
    const on = running ? smooth(0, T.on, t) * (1 - smooth(T.off, T.end - 0.1, t)) : 0;
    const d = driverG.current;
    v.e.set(pitch, PARK.yaw, roll);
    const seat = v.b.copy(SEAT).applyEuler(v.e).add(pos);
    seat.y += bounce;
    d.position.lerpVectors(v.stand, seat, on);
    d.position.y += Math.sin(Math.PI * on) * (running && (t < T.on || t > T.off) ? 1.1 : 0);
    d.rotation.set(0, MathUtils.lerp(0.35, PARK.yaw, on), 0, 'YXZ');
    d.scale.setScalar(MathUtils.lerp(1, IN_CAR, on));
    const shut = running ? smooth(0.35, 0.65, t) * (1 - smooth(T.off + 0.15, T.end - 0.2, t)) : 0;
    if (visor.current) visor.current.rotation.x = -0.75 * (1 - shut);
  });

  if (!car) return <Driver visor={visor} roundel={roundel} />;
  return (
    <group>
      <group ref={driverG} position={STAND.toArray()} rotation={[0, 0.35, 0]}>
        <Driver visor={visor} roundel={roundel} />
      </group>
      <group ref={carG} position={[PARK.x, 0, PARK.z]} rotation={[0, PARK.yaw, 0]}>
        <group ref={body}><Car wheels={wheels} roundel={roundel} /></group>
      </group>
      <PitBoard arm={arm} face={face} />
      {Array.from({ length: MARKS }, (_, i) => (
        <mesh key={`m${i}`} ref={(m) => { marks.current[i] = m; }} visible={false} renderOrder={-1}>
          <planeGeometry args={[0.3, 0.34]} />
          <meshBasicMaterial color="#1b1c20" transparent opacity={0} depthWrite={false} />
        </mesh>
      ))}
      {Array.from({ length: PUFFS }, (_, i) => (
        <mesh key={`p${i}`} ref={(m) => { puffs.current[i] = m; }} visible={false}>
          <sphereGeometry args={[1, 12, 8]} />
          <meshStandardMaterial color="#eef0f3" roughness={1} transparent opacity={0} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}
