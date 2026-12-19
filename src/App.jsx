import React, { useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { SURFACES, VEHICLES } from './data/vehicles';
import { TireAudioEngine } from './audio/tireAudio';

const CAR_STYLES = {
  'corolla-wxb':   { color: '#e2e8f0', width: 1.78, height: 0.55, length: 4.35, cabinH: 0.48, cabinL: 2.1, wheelR: 0.33, rideH: 0.36 },
  'corolla-s':     { color: '#dc2626', width: 1.76, height: 0.56, length: 4.54, cabinH: 0.50, cabinL: 2.1, wheelR: 0.32, rideH: 0.38 },
  'a4-quattro':    { color: '#334155', width: 1.84, height: 0.54, length: 4.72, cabinH: 0.47, cabinL: 2.2, wheelR: 0.35, rideH: 0.36 },
  'expedition-xl': { color: '#1e3a8a', width: 2.03, height: 0.85, length: 5.33, cabinH: 0.72, cabinL: 3.3, wheelR: 0.42, rideH: 0.52 },
  'lc-v8':         { color: '#0f172a', width: 1.98, height: 0.86, length: 4.95, cabinH: 0.74, cabinL: 3.1, wheelR: 0.42, rideH: 0.54 },
};

function EngineAudio() {
  const ctxRef = useRef(null);
  const oscRef = useRef(null);
  const gainRef = useRef(null);

  return {
    unlock() {
      if (ctxRef.current) {
        if (ctxRef.current.state === 'suspended') ctxRef.current.resume();
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      osc.type = 'sawtooth';
      osc.frequency.value = 65;
      filter.type = 'lowpass';
      filter.frequency.value = 320;
      gain.gain.value = 0.0;
      osc.connect(filter).connect(gain).connect(ctx.destination);
      osc.start();
      ctxRef.current = ctx;
      oscRef.current = osc;
      gainRef.current = gain;
    },
    update(rpmNorm, throttle) {
      if (!ctxRef.current || !oscRef.current || !gainRef.current) return;
      const now = ctxRef.current.currentTime;
      oscRef.current.frequency.setTargetAtTime(55 + rpmNorm * 145, now, 0.05);
      gainRef.current.gain.setTargetAtTime(0.03 + throttle * 0.07, now, 0.05);
    },
  };
}

function CarModel({ style, wheelFL, wheelFR, wheelRL, wheelRR, bodyTiltRef, braking }) {
  const xOff = style.width * 0.48;
  const zFront = style.length * 0.31;
  const zRear = -style.length * 0.31;

  const WheelMesh = ({ innerRef }) => (
    <group ref={innerRef}>
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[style.wheelR, style.wheelR, 0.24, 16]} />
        <meshStandardMaterial color="#111827" roughness={0.9} />
      </mesh>
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[style.wheelR * 0.62, style.wheelR * 0.62, 0.26, 8]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.3} />
      </mesh>
    </group>
  );

  return (
    <group>
      {/* Sprung Body (pitch & roll suspension) */}
      <group ref={bodyTiltRef} position={[0, style.rideH + style.height * 0.5, 0]}>
        <mesh castShadow>
          <boxGeometry args={[style.width, style.height, style.length]} />
          <meshStandardMaterial color={style.color} metalness={0.45} roughness={0.35} />
        </mesh>
        <mesh position={[0, style.height * 0.5 + style.cabinH * 0.48, -style.length * 0.06]} castShadow>
          <boxGeometry args={[style.width * 0.84, style.cabinH, style.cabinL]} />
          <meshStandardMaterial color="#0f172a" roughness={0.15} metalness={0.8} />
        </mesh>
        {/* Headlights (+Z is forward) */}
        <mesh position={[-style.width * 0.33, 0.05, style.length * 0.5 + 0.01]}>
          <boxGeometry args={[0.35, 0.14, 0.04]} />
          <meshStandardMaterial color="#fef08a" emissive="#fef08a" emissiveIntensity={1.5} />
        </mesh>
        <mesh position={[style.width * 0.33, 0.05, style.length * 0.5 + 0.01]}>
          <boxGeometry args={[0.35, 0.14, 0.04]} />
          <meshStandardMaterial color="#fef08a" emissive="#fef08a" emissiveIntensity={1.5} />
        </mesh>
        {/* Brake Lights (-Z is rear) */}
        <mesh position={[-style.width * 0.33, 0.06, -style.length * 0.5 - 0.01]}>
          <boxGeometry args={[0.38, 0.14, 0.04]} />
          <meshStandardMaterial color="#ef4444" emissive="#ef4444" emissiveIntensity={braking ? 3 : 0.4} />
        </mesh>
        <mesh position={[style.width * 0.33, 0.06, -style.length * 0.5 - 0.01]}>
          <boxGeometry args={[0.38, 0.14, 0.04]} />
          <meshStandardMaterial color="#ef4444" emissive="#ef4444" emissiveIntensity={braking ? 3 : 0.4} />
        </mesh>
      </group>

      {/* Unsprung Wheels */}
      <group position={[-xOff, style.wheelR, zFront]}><WheelMesh innerRef={wheelFL} /></group>
      <group position={[xOff, style.wheelR, zFront]}><WheelMesh innerRef={wheelFR} /></group>
      <group position={[-xOff, style.wheelR, zRear]}><WheelMesh innerRef={wheelRL} /></group>
      <group position={[xOff, style.wheelR, zRear]}><WheelMesh innerRef={wheelRR} /></group>
    </group>
  );
}

function ProvingGround({ vehicle, surfaceKey, controlsRef, onTelemetry, tireAudio, engineAudio }) {
  const { camera } = useThree();
  const carRef = useRef();
  const bodyTiltRef = useRef();
  const wheelFL = useRef();
  const wheelFR = useRef();
  const wheelRL = useRef();
  const wheelRR = useRef();

  const state = useRef({
    x: 0, z: 0, vx: 0, vz: 0, yaw: 0,
    steer: 0, wheelSpin: 0, pitch: 0, roll: 0,
    gear: 1, rpm: 900, timer: 0,
  });

  const style = CAR_STYLES[vehicle.id] || CAR_STYLES['a4-quattro'];
  const surface = SURFACES[surfaceKey];
  const camTarget = useMemo(() => new THREE.Vector3(), []);
  const lookTarget = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const s = state.current;
    const c = controlsRef.current;

    const fwdX = Math.sin(s.yaw);
    const fwdZ = Math.cos(s.yaw);
    const rightX = Math.cos(s.yaw);
    const rightZ = -Math.sin(s.yaw);

    const vFwd = s.vx * fwdX + s.vz * fwdZ;
    const vLat = s.vx * rightX + s.vz * rightZ;

    // Smooth steering angle
    const targetSteer = (c.left - c.right) * 0.45;
    s.steer += (targetSteer - s.steer) * Math.min(1, dt * 10);

    // Load-sensitive grip
    const loadFactor = Math.max(0.68, 1 - ((vehicle.massKg - 1250) / 2200) * surface.loadSensitivity);
    const effectiveMu = surface.mu * loadFactor;

    // Real-feeling acceleration, braking & reverse
    const maxAccel = (vehicle.peakPowerKw * 1000) / vehicle.massKg * 0.11;
    let aFwd = 0;
    if (c.throttle > 0) aFwd += maxAccel * effectiveMu * 1.15;
    if (c.brake > 0) {
      if (vFwd > 0.6) aFwd -= 16 * effectiveMu;
      else aFwd -= maxAccel * 0.65 * effectiveMu; // reverse gear
    }
    // Aero + rolling drag
    aFwd -= vFwd * (0.18 + Math.abs(vFwd) * 0.012);

    const nextVFwd = Math.max(-14, Math.min(58, vFwd + aFwd * dt));
    const nextVLat = vLat * Math.exp(-effectiveMu * 5.8 * dt);

    const speed = Math.hypot(nextVFwd, nextVLat);
    if (Math.abs(nextVFwd) > 0.15) {
      const turnFactor = (nextVFwd >= 0 ? 1 : -1) * Math.min(1, Math.abs(nextVFwd) / 5);
      s.yaw += s.steer * turnFactor * 2.4 * dt * (1 / (1 + speed * 0.025));
    }

    const nFwdX = Math.sin(s.yaw);
    const nFwdZ = Math.cos(s.yaw);
    const nRightX = Math.cos(s.yaw);
    const nRightZ = -Math.sin(s.yaw);

    s.vx = nFwdX * nextVFwd + nRightX * nextVLat;
    s.vz = nFwdZ * nextVFwd + nRightZ * nextVLat;
    s.x += s.vx * dt;
    s.z += s.vz * dt;

    // Automatic gears + RPM
    const speedKmh = Math.abs(nextVFwd) * 3.6;
    const gear = nextVFwd < -0.5 ? 'R' : Math.min(vehicle.gearRatios.length, Math.max(1, Math.ceil(speedKmh / 28)));
    const gearSpan = 28;
    const rpmNorm = gear === 'R' ? Math.min(1, speedKmh / 40) : Math.min(1, ((speedKmh % gearSpan) / gearSpan) * 0.8 + 0.18);
    s.rpm = 900 + rpmNorm * 5600;

    // Wheel spin & suspension lean
    s.wheelSpin += (nextVFwd / style.wheelR) * dt;
    const targetPitch = -aFwd * 0.008;
    const targetRoll = -nextVLat * 0.025;
    s.pitch += (targetPitch - s.pitch) * Math.min(1, dt * 8);
    s.roll += (targetRoll - s.roll) * Math.min(1, dt * 8);

    if (carRef.current) {
      carRef.current.position.set(s.x, 0, s.z);
      carRef.current.rotation.y = s.yaw;
    }
    if (bodyTiltRef.current) {
      bodyTiltRef.current.rotation.x = s.pitch;
      bodyTiltRef.current.rotation.z = s.roll;
    }
    if (wheelFL.current && wheelFR.current) {
      wheelFL.current.rotation.y = s.steer;
      wheelFR.current.rotation.y = s.steer;
      wheelFL.current.children[0].rotation.x = s.wheelSpin;
      wheelFR.current.children[0].rotation.x = s.wheelSpin;
    }
    if (wheelRL.current && wheelRR.current) {
      wheelRL.current.children[0].rotation.x = s.wheelSpin;
      wheelRR.current.children[0].rotation.x = s.wheelSpin;
    }

    // Smooth chase camera behind car (-Z local)
    const camDist = style.length * 1.9 + 2.8;
    const camH = style.height * 2.2 + 2.4;
    camTarget.set(s.x - nFwdX * camDist, camH, s.z - nFwdZ * camDist);
    camera.position.lerp(camTarget, Math.min(1, dt * 6.5));
    lookTarget.set(s.x + nFwdX * 3, 1.0, s.z + nFwdZ * 3);
    camera.lookAt(lookTarget);

    // Audio
    const absLat = Math.abs(nextVLat);
    tireAudio.update(absLat, surface);
    engineAudio.update(rpmNorm, c.throttle);

    // Throttle React telemetry updates (~15Hz)
    s.timer += dt;
    if (s.timer > 0.065) {
      s.timer = 0;
      const driftDeg = speed > 1.5 ? (Math.atan2(absLat, Math.abs(nextVFwd) + 0.01) * 180) / Math.PI : 0;
      onTelemetry({ speedKmh: speed * 3.6, gear, rpm: Math.round(s.rpm), driftDeg });
    }
  });

  const groundColor = surfaceKey === 'tarmac' ? '#1f2937' : surfaceKey === 'gravel' ? '#78624a' : '#dbeafe';

  return (
    <>
      <color attach="background" args={[surfaceKey === 'ice' ? '#0f172a' : '#0b1120']} />
      <ambientLight intensity={0.75} />
      <directionalLight position={[40, 60, 30]} intensity={1.35} castShadow />

      {/* Main Proving Ground */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[1200, 1200]} />
        <meshStandardMaterial color={groundColor} roughness={0.92} />
      </mesh>
      <gridHelper args={[600, 120, '#475569', '#1e293b']} position={[0, 0.01, 0]} />

      {/* Runway Lane Markers */}
      {Array.from({ length: 24 }).map((_, i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, -40 + i * 20]}>
          <planeGeometry args={[0.45, 7]} />
          <meshStandardMaterial color="#facc15" />
        </mesh>
      ))}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-6, 0.02, 180]}>
        <planeGeometry args={[0.35, 500]} />
        <meshStandardMaterial color="#e2e8f0" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[6, 0.02, 180]}>
        <planeGeometry args={[0.35, 500]} />
        <meshStandardMaterial color="#e2e8f0" />
      </mesh>

      <group ref={carRef}>
        <CarModel
          style={style}
          wheelFL={wheelFL} wheelFR={wheelFR} wheelRL={wheelRL} wheelRR={wheelRR}
          bodyTiltRef={bodyTiltRef}
          braking={controlsRef.current.brake > 0}
        />
      </group>
    </>
  );
}

const padStyle = {
  userSelect: 'none',
  WebkitUserSelect: 'none',
  WebkitTouchCallout: 'none',
  touchAction: 'none',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 14,
  border: '2px solid rgba(255,255,255,0.28)',
  color: '#fff',
  fontWeight: 800,
  letterSpacing: 1,
  cursor: 'pointer',
};

export default function App() {
  const [vehicleId, setVehicleId] = useState(VEHICLES[2].id);
  const [surfaceKey, setSurfaceKey] = useState('tarmac');
  const [telemetry, setTelemetry] = useState({ speedKmh: 0, gear: 1, rpm: 900, driftDeg: 0 });
  const controlsRef = useRef({ throttle: 0, brake: 0, left: 0, right: 0 });

  const tireAudio = useMemo(() => new TireAudioEngine(), []);
  const engineAudio = EngineAudio();

  const vehicle = VEHICLES.find((v) => v.id === vehicleId) || VEHICLES[0];

  const bindControl = (key) => ({
    onPointerDown: (e) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      tireAudio.unlock();
      engineAudio.unlock();
      controlsRef.current[key] = 1;
    },
    onPointerUp: (e) => {
      e.preventDefault();
      controlsRef.current[key] = 0;
    },
    onPointerCancel: () => { controlsRef.current[key] = 0; },
    onContextMenu: (e) => e.preventDefault(),
  });

  return (
    <div style={{
      width: '100vw', height: '100dvh', position: 'relative', overflow: 'hidden',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      userSelect: 'none', WebkitUserSelect: 'none', touchAction: 'none',
    }}>
      <Canvas shadows camera={{ position: [0, 5, -10], fov: 56 }}>
        <ProvingGround
          vehicle={vehicle}
          surfaceKey={surfaceKey}
          controlsRef={controlsRef}
          onTelemetry={setTelemetry}
          tireAudio={tireAudio}
          engineAudio={engineAudio}
        />
      </Canvas>

      {/* Top HUD */}
      <div style={{ position: 'absolute', top: 10, left: 10, right: 10, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        <select
          value={vehicleId}
          onChange={(e) => setVehicleId(e.target.value)}
          style={{ background: '#0f172a', color: '#f8fafc', border: '1px solid #334155', borderRadius: 8, padding: '6px 8px', fontSize: 13 }}
        >
          {VEHICLES.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>

        {Object.keys(SURFACES).map((k) => (
          <button
            key={k}
            onClick={() => setSurfaceKey(k)}
            style={{
              background: surfaceKey === k ? '#0284c7' : 'rgba(15,23,42,0.85)',
              color: '#f8fafc', border: '1px solid #334155', borderRadius: 8, padding: '6px 10px', fontSize: 12, fontWeight: 600,
            }}
          >
            {SURFACES[k].label}
          </button>
        ))}
      </div>

      {/* Telemetry Cluster */}
      <div style={{
        position: 'absolute', top: 62, left: 10,
        background: 'rgba(15,23,42,0.82)', border: '1px solid rgba(148,163,184,0.3)',
        borderRadius: 10, padding: '8px 12px', display: 'flex', gap: 14, alignItems: 'baseline',
        pointerEvents: 'none',
      }}>
        <div><span style={{ fontSize: 26, fontWeight: 800 }}>{telemetry.speedKmh.toFixed(0)}</span> <span style={{ fontSize: 11, color: '#94a3b8' }}>km/h</span></div>
        <div><span style={{ fontSize: 18, fontWeight: 800, color: '#38bdf8' }}>G:{telemetry.gear}</span></div>
        <div style={{ fontSize: 12, color: '#cbd5e1' }}>{telemetry.rpm} RPM</div>
        <div style={{ fontSize: 12, color: telemetry.driftDeg > 8 ? '#fbbf24' : '#94a3b8' }}>Drift {telemetry.driftDeg.toFixed(0)}°</div>
      </div>

      {/* Graphical Touch Controls (Steering Left / Pedals Right) */}
      <div style={{
        position: 'absolute', bottom: 26, left: 16, right: 16,
        display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end',
        pointerEvents: 'none',
      }}>
        <div style={{ display: 'flex', gap: 12, pointerEvents: 'auto' }}>
          <div {...bindControl('left')} style={{ ...padStyle, width: 74, height: 74, background: 'rgba(15,23,42,0.75)', fontSize: 28 }}>◀</div>
          <div {...bindControl('right')} style={{ ...padStyle, width: 74, height: 74, background: 'rgba(15,23,42,0.75)', fontSize: 28 }}>▶</div>
        </div>
        <div style={{ display: 'flex', gap: 12, pointerEvents: 'auto', alignItems: 'flex-end' }}>
          <div {...bindControl('brake')} style={{ ...padStyle, width: 70, height: 86, background: 'linear-gradient(180deg, rgba(220,38,38,0.85), rgba(127,29,29,0.9))', fontSize: 11, flexDirection: 'column' }}>
            <span style={{ fontSize: 20 }}>▼</span>
            <span>BRK / R</span>
          </div>
          <div {...bindControl('throttle')} style={{ ...padStyle, width: 78, height: 118, background: 'linear-gradient(180deg, rgba(22,163,74,0.9), rgba(20,83,45,0.95))', fontSize: 12, flexDirection: 'column' }}>
            <span style={{ fontSize: 24 }}>▲</span>
            <span>GAS</span>
          </div>
        </div>
      </div>
    </div>
  );
}
