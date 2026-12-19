import React, { useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { SURFACES, VEHICLES } from './data/vehicles';
import { TireAudioEngine } from './audio/tireAudio';

const CAR_STYLES = {
  'corolla-wxb':   { color: '#f1f5f9', accent: '#0f172a', width: 1.78, height: 0.50, length: 4.35, cabinH: 0.44, cabinL: 2.0, wheelR: 0.33, rideH: 0.32, cyl: 4, turbo: false, hybrid: true },
  'corolla-s':     { color: '#dc2626', accent: '#1e293b', width: 1.76, height: 0.52, length: 4.54, cabinH: 0.46, cabinL: 2.0, wheelR: 0.32, rideH: 0.34, cyl: 4, turbo: false, hybrid: false },
  'a4-quattro':    { color: '#1e293b', accent: '#94a3b8', width: 1.84, height: 0.49, length: 4.72, cabinH: 0.43, cabinL: 2.1, wheelR: 0.35, rideH: 0.31, cyl: 4, turbo: true,  hybrid: false },
  'expedition-xl': { color: '#1d4ed8', accent: '#0f172a', width: 2.03, height: 0.80, length: 5.33, cabinH: 0.68, cabinL: 3.2, wheelR: 0.42, rideH: 0.48, cyl: 6, turbo: true,  hybrid: false },
  'lc-v8':         { color: '#0f172a', accent: '#cbd5e1', width: 1.98, height: 0.82, length: 4.95, cabinH: 0.70, cabinL: 3.0, wheelR: 0.42, rideH: 0.50, cyl: 8, turbo: false, hybrid: false },
};

function EngineAudio() {
  const ref = useRef(null);

  return {
    unlock() {
      if (ref.current) {
        if (ref.current.ctx.state === 'suspended') ref.current.ctx.resume();
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();

      // Primary + sub-harmonic oscillators (firing-order voice)
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const sub = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      sub.type = 'sine';

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 380;
      filter.Q.value = 1.8;

      const engGain = ctx.createGain();
      engGain.gain.value = 0;

      // Turbo whistle
      const turboOsc = ctx.createOscillator();
      turboOsc.type = 'sine';
      turboOsc.frequency.value = 1800;
      const turboGain = ctx.createGain();
      turboGain.gain.value = 0;

      // Gravel / surface scrub noise (always reactive)
      const bufSize = ctx.sampleRate * 1.5;
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      const nFilter = ctx.createBiquadFilter();
      nFilter.type = 'bandpass';
      nFilter.frequency.value = 800;
      nFilter.Q.value = 1.1;
      const nGain = ctx.createGain();
      nGain.gain.value = 0;

      osc1.connect(filter);
      osc2.connect(filter);
      sub.connect(filter);
      filter.connect(engGain).connect(ctx.destination);
      turboOsc.connect(turboGain).connect(ctx.destination);
      noise.connect(nFilter).connect(nGain).connect(ctx.destination);

      osc1.start();
      osc2.start();
      sub.start();
      turboOsc.start();
      noise.start();

      ref.current = { ctx, osc1, osc2, sub, filter, engGain, turboOsc, turboGain, nFilter, nGain };
    },
    update(rpm, throttle, speedKmh, slip, surfaceKey, style) {
      const a = ref.current;
      if (!a) return;
      const now = a.ctx.currentTime;
      const baseHz = (rpm / 60) * (style.cyl / 2);

      a.osc1.frequency.setTargetAtTime(style.hybrid && speedKmh < 18 ? 140 + speedKmh * 18 : baseHz * 0.5, now, 0.04);
      a.osc2.frequency.setTargetAtTime(baseHz, now, 0.04);
      a.sub.frequency.setTargetAtTime(baseHz * 0.25, now, 0.04);

      const load = 0.25 + throttle * 0.75;
      a.filter.frequency.setTargetAtTime(220 + (rpm / 6500) * 1100 * load, now, 0.05);
      a.engGain.gain.setTargetAtTime((style.hybrid && speedKmh < 12 ? 0.03 : 0.065) * load, now, 0.05);

      // Turbo whistle
      const tAmt = style.turbo ? Math.max(0, (rpm - 2000) / 4500) * throttle : 0;
      a.turboOsc.frequency.setTargetAtTime(1600 + tAmt * 2600, now, 0.06);
      a.turboGain.gain.setTargetAtTime(tAmt * 0.04, now, 0.06);

      // Surface gravel / ice / tarmac slip audio
      const moving = Math.min(1, speedKmh / 25);
      const isGravel = surfaceKey === 'gravel';
      const isIce = surfaceKey === 'ice';
      const baseScrub = isGravel ? moving * 0.14 : isIce ? moving * 0.05 : 0;
      const slipBoost = Math.min(0.26, slip * (isGravel ? 0.08 : 0.05));
      a.nFilter.frequency.setTargetAtTime(isGravel ? 520 + speedKmh * 6 : isIce ? 1400 : 1900, now, 0.05);
      a.nGain.gain.setTargetAtTime(baseScrub + slipBoost, now, 0.04);
    },
  };
}

function CarModel({ style, wheelFL, wheelFR, wheelRL, wheelRR, bodyTiltRef, braking }) {
  const xOff = style.width * 0.48;
  const zFront = style.length * 0.30;
  const zRear = -style.length * 0.30;

  const WheelMesh = ({ innerRef }) => (
    <group ref={innerRef}>
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[style.wheelR, style.wheelR, 0.24, 14]} />
        <meshStandardMaterial color="#111827" roughness={0.9} />
      </mesh>
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[style.wheelR * 0.62, style.wheelR * 0.62, 0.26, 8]} />
        <meshStandardMaterial color="#cbd5e1" metalness={0.65} roughness={0.28} />
      </mesh>
    </group>
  );

  return (
    <group>
      <group ref={bodyTiltRef} position={[0, style.rideH + style.height * 0.5, 0]}>
        {/* Lower body + sculpted bumper trim */}
        <mesh>
          <boxGeometry args={[style.width, style.height, style.length]} />
          <meshStandardMaterial color={style.color} metalness={0.4} roughness={0.35} />
        </mesh>
        <mesh position={[0, -style.height * 0.42, 0]}>
          <boxGeometry args={[style.width * 1.02, 0.12, style.length * 1.02]} />
          <meshStandardMaterial color={style.accent} roughness={0.6} />
        </mesh>
        {/* Cabin roof */}
        <mesh position={[0, style.height * 0.5 + style.cabinH * 0.46, -style.length * 0.07]}>
          <boxGeometry args={[style.width * 0.80, style.cabinH, style.cabinL]} />
          <meshStandardMaterial color={style.color} metalness={0.4} roughness={0.35} />
        </mesh>
        {/* Sloped rear & front glass */}
        <mesh position={[0, style.height * 0.5 + style.cabinH * 0.40, -style.length * 0.07 - style.cabinL * 0.52]} rotation={[0.45, 0, 0]}>
          <boxGeometry args={[style.width * 0.74, style.cabinH * 0.9, 0.06]} />
          <meshStandardMaterial color="#0f172a" roughness={0.1} metalness={0.85} />
        </mesh>
        <mesh position={[0, style.height * 0.5 + style.cabinH * 0.40, -style.length * 0.07 + style.cabinL * 0.52]} rotation={[-0.45, 0, 0]}>
          <boxGeometry args={[style.width * 0.74, style.cabinH * 0.9, 0.06]} />
          <meshStandardMaterial color="#0f172a" roughness={0.1} metalness={0.85} />
        </mesh>
        {/* Side mirrors */}
        <mesh position={[-style.width * 0.52, style.height * 0.48, style.length * 0.12]}>
          <boxGeometry args={[0.18, 0.1, 0.14]} />
          <meshStandardMaterial color={style.color} />
        </mesh>
        <mesh position={[style.width * 0.52, style.height * 0.48, style.length * 0.12]}>
          <boxGeometry args={[0.18, 0.1, 0.14]} />
          <meshStandardMaterial color={style.color} />
        </mesh>
        {/* Brake lights */}
        <mesh position={[-style.width * 0.34, 0.04, -style.length * 0.51 - 0.01]}>
          <boxGeometry args={[0.38, 0.11, 0.04]} />
          <meshBasicMaterial color={braking ? '#ff2a2a' : '#7f1d1d'} />
        </mesh>
        <mesh position={[style.width * 0.34, 0.04, -style.length * 0.51 - 0.01]}>
          <boxGeometry args={[0.38, 0.11, 0.04]} />
          <meshBasicMaterial color={braking ? '#ff2a2a' : '#7f1d1d'} />
        </mesh>
        {/* Twin exhaust tips */}
        <mesh position={[-style.width * 0.28, -style.height * 0.44, -style.length * 0.52]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.055, 0.055, 0.12, 8]} />
          <meshStandardMaterial color="#64748b" metalness={0.8} roughness={0.2} />
        </mesh>
        <mesh position={[style.width * 0.28, -style.height * 0.44, -style.length * 0.52]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.055, 0.055, 0.12, 8]} />
          <meshStandardMaterial color="#64748b" metalness={0.8} roughness={0.2} />
        </mesh>
      </group>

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

    const targetSteer = (c.left - c.right) * 0.45;
    s.steer += (targetSteer - s.steer) * Math.min(1, dt * 11);

    const loadFactor = Math.max(0.68, 1 - ((vehicle.massKg - 1250) / 2200) * surface.loadSensitivity);
    const effectiveMu = surface.mu * loadFactor;

    const maxAccel = (vehicle.peakPowerKw * 1000) / vehicle.massKg * 0.13;
    let aFwd = 0;
    if (c.throttle > 0) aFwd += maxAccel * effectiveMu * 1.25;
    if (c.brake > 0) {
      if (vFwd > 0.6) aFwd -= 18 * effectiveMu;
      else aFwd -= maxAccel * 0.65 * effectiveMu;
    }
    aFwd -= vFwd * (0.14 + Math.abs(vFwd) * 0.01);

    const nextVFwd = Math.max(-15, Math.min(62, vFwd + aFwd * dt));
    const nextVLat = vLat * Math.exp(-effectiveMu * 4.2 * dt);

    const speed = Math.hypot(nextVFwd, nextVLat);
    if (Math.abs(nextVFwd) > 0.15) {
      const turnFactor = (nextVFwd >= 0 ? 1 : -1) * Math.min(1, Math.abs(nextVFwd) / 4.5);
      s.yaw += s.steer * turnFactor * 2.6 * dt * (1 / (1 + speed * 0.022));
    }

    const nFwdX = Math.sin(s.yaw);
    const nFwdZ = Math.cos(s.yaw);
    const nRightX = Math.cos(s.yaw);
    const nRightZ = -Math.sin(s.yaw);

    s.vx = nFwdX * nextVFwd + nRightX * nextVLat;
    s.vz = nFwdZ * nextVFwd + nRightZ * nextVLat;
    s.x += s.vx * dt;
    s.z += s.vz * dt;

    const speedKmh = Math.abs(nextVFwd) * 3.6;
    const gear = nextVFwd < -0.5 ? 'R' : Math.min(vehicle.gearRatios.length, Math.max(1, Math.ceil(speedKmh / 28)));
    const rpmNorm = gear === 'R' ? Math.min(1, speedKmh / 40) : Math.min(1, ((speedKmh % 28) / 28) * 0.8 + 0.18);
    s.rpm = 900 + rpmNorm * 5600;

    s.wheelSpin += (nextVFwd / style.wheelR) * dt;
    s.pitch += (-aFwd * 0.008 - s.pitch) * Math.min(1, dt * 8);
    s.roll += (-nextVLat * 0.028 - s.roll) * Math.min(1, dt * 8);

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

    const camDist = style.length * 1.65 + 2.4;
    const camH = style.height * 2.0 + 2.0;
    camTarget.set(s.x - nFwdX * camDist, camH, s.z - nFwdZ * camDist);
    camera.position.lerp(camTarget, Math.min(1, dt * 8));
    lookTarget.set(s.x + nFwdX * 3.5, 0.9, s.z + nFwdZ * 3.5);
    camera.lookAt(lookTarget);

    const absLat = Math.abs(nextVLat);
    const totalSlip = absLat + (c.throttle > 0 && surfaceKey !== 'tarmac' ? 2.5 : 0);
    tireAudio.update(totalSlip, surface);
    engineAudio.update(s.rpm, c.throttle, speedKmh, totalSlip, surfaceKey, style);

    s.timer += dt;
    if (s.timer > 0.12) {
      s.timer = 0;
      const driftDeg = speed > 1.5 ? (Math.atan2(absLat, Math.abs(nextVFwd) + 0.01) * 180) / Math.PI : 0;
      onTelemetry({ speedKmh: speed * 3.6, gear, rpm: Math.round(s.rpm), driftDeg });
    }
  });

  const groundColor = surfaceKey === 'tarmac' ? '#1f2937' : surfaceKey === 'gravel' ? '#7c6244' : '#cbd5e1';

  return (
    <>
      <color attach="background" args={[surfaceKey === 'ice' ? '#1e293b' : '#0f172a']} />
      <ambientLight intensity={0.95} />
      <directionalLight position={[30, 50, 20]} intensity={1.2} />

      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1000, 1000]} />
        <meshStandardMaterial color={groundColor} roughness={0.92} />
      </mesh>
      <gridHelper args={[400, 80, '#475569', '#334155']} position={[0, 0.01, 0]} />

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
    onPointerUp: (e) => { e.preventDefault(); controlsRef.current[key] = 0; },
    onPointerCancel: () => { controlsRef.current[key] = 0; },
    onContextMenu: (e) => e.preventDefault(),
  });

  return (
    <div style={{
      width: '100vw', height: '100dvh', position: 'relative', overflow: 'hidden',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      userSelect: 'none', WebkitUserSelect: 'none', touchAction: 'none',
    }}>
      <Canvas dpr={[1, 1.25]} gl={{ antialias: false, powerPreference: 'high-performance' }} camera={{ position: [0, 4.5, -9], fov: 56 }}>
        <ProvingGround
          vehicle={vehicle}
          surfaceKey={surfaceKey}
          controlsRef={controlsRef}
          onTelemetry={setTelemetry}
          tireAudio={tireAudio}
          engineAudio={engineAudio}
        />
      </Canvas>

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

      <div style={{
        position: 'absolute', top: 62, left: 10,
        background: 'rgba(15,23,42,0.82)', border: '1px solid rgba(148,163,184,0.3)',
        borderRadius: 10, padding: '8px 12px', display: 'flex', gap: 14, alignItems: 'baseline', pointerEvents: 'none',
      }}>
        <div><span style={{ fontSize: 26, fontWeight: 800 }}>{telemetry.speedKmh.toFixed(0)}</span> <span style={{ fontSize: 11, color: '#94a3b8' }}>km/h</span></div>
        <div><span style={{ fontSize: 18, fontWeight: 800, color: '#38bdf8' }}>G:{telemetry.gear}</span></div>
        <div style={{ fontSize: 12, color: '#cbd5e1' }}>{telemetry.rpm} RPM</div>
        <div style={{ fontSize: 12, color: telemetry.driftDeg > 8 ? '#fbbf24' : '#94a3b8' }}>Drift {telemetry.driftDeg.toFixed(0)}°</div>
      </div>

      <div style={{
        position: 'absolute', bottom: 26, left: 16, right: 16,
        display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', pointerEvents: 'none',
      }}>
        <div style={{ display: 'flex', gap: 12, pointerEvents: 'auto' }}>
          <div {...bindControl('left')} style={{ ...padStyle, width: 74, height: 74, background: 'rgba(15,23,42,0.75)', fontSize: 28 }}>◀</div>
          <div {...bindControl('right')} style={{ ...padStyle, width: 74, height: 74, background: 'rgba(15,23,42,0.75)', fontSize: 28 }}>▶</div>
        </div>
        <div style={{ display: 'flex', gap: 12, pointerEvents: 'auto', alignItems: 'flex-end' }}>
          <div {...bindControl('brake')} style={{ ...padStyle, width: 70, height: 86, background: 'linear-gradient(180deg, rgba(220,38,38,0.85), rgba(127,29,29,0.9))', fontSize: 11, flexDirection: 'column' }}>
            <span style={{ fontSize: 20 }}>▼</span><span>BRK / R</span>
          </div>
          <div {...bindControl('throttle')} style={{ ...padStyle, width: 78, height: 118, background: 'linear-gradient(180deg, rgba(22,163,74,0.9), rgba(20,83,45,0.95))', fontSize: 12, flexDirection: 'column' }}>
            <span style={{ fontSize: 24 }}>▲</span><span>GAS</span>
          </div>
        </div>
      </div>
    </div>
  );
}
