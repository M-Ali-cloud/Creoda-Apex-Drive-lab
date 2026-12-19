import React, { useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SURFACES, VEHICLES } from './data/vehicles';
import { TireAudioEngine } from './audio/tireAudio';

function ProvingGround({ vehicle, surfaceKey, controls, onTelemetry, audio }) {
  const carRef = useRef();
  const state = useRef({ x: 0, z: 0, vx: 0, vz: 0, yaw: 0, speedKmh: 0, driftDeg: 0 });
  const surface = SURFACES[surfaceKey];

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const s = state.current;
    const fwdX = Math.sin(s.yaw);
    const fwdZ = Math.cos(s.yaw);
    const rightX = Math.cos(s.yaw);
    const rightZ = -Math.sin(s.yaw);

    const vFwd = s.vx * fwdX + s.vz * fwdZ;
    const vLat = s.vx * rightX + s.vz * rightZ;

    // Load-sensitive grip penalty so heavier SUVs brake/turn slightly wider on low-mu surfaces
    const loadFactor = Math.max(0.65, 1 - ((vehicle.massKg - 1250) / 2000) * surface.loadSensitivity);
    const effectiveMu = surface.mu * loadFactor;

    const accelPower = (vehicle.peakPowerKw * 1000) / vehicle.massKg;
    const throttleForce = (controls.throttle - controls.brake) * accelPower * 0.14;
    const nextVFwd = vFwd + throttleForce * dt;
    const nextVLat = vLat * Math.exp(-effectiveMu * 6.5 * dt);

    const speed = Math.hypot(nextVFwd, nextVLat);
    const steerRate = (controls.left - controls.right) * Math.min(2.4, 0.6 + speed * 0.12);
    s.yaw += steerRate * dt * (nextVFwd >= -0.2 ? 1 : -1);

    const nFwdX = Math.sin(s.yaw);
    const nFwdZ = Math.cos(s.yaw);
    const nRightX = Math.cos(s.yaw);
    const nRightZ = -Math.sin(s.yaw);

    s.vx = nFwdX * nextVFwd + nRightX * nextVLat;
    s.vz = nFwdZ * nextVFwd + nRightZ * nextVLat;
    s.x += s.vx * dt;
    s.z += s.vz * dt;

    if (carRef.current) {
      carRef.current.position.set(s.x, 0.45, s.z);
      carRef.current.rotation.y = s.yaw;
    }

    const absLat = Math.abs(nextVLat);
    audio.update(absLat, surface);

    const speedKmh = speed * 3.6;
    const driftDeg = speed > 1.5 ? (Math.atan2(absLat, Math.abs(nextVFwd) + 0.01) * 180) / Math.PI : 0;
    onTelemetry({ speedKmh, driftDeg });
  });

  const groundColor = useMemo(
    () => (surfaceKey === 'tarmac' ? '#262b34' : surfaceKey === 'gravel' ? '#6b5b4b' : '#cbd5e1'),
    [surfaceKey]
  );

  return (
    <>
      <ambientLight intensity={0.7} />
      <directionalLight position={[25, 40, 15]} intensity={1.2} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[400, 400]} />
        <meshStandardMaterial color={groundColor} roughness={0.9} />
      </mesh>
      <gridHelper args={[400, 80, '#475569', '#1e293b']} />
      <group ref={carRef}> position={[0, 0.45, 0]}>
        <boxGeometry args={[1.8, 0.9, 4.1]} />
        <meshStandardMaterial color="#38bdf8" />
      </mesh>
    </>
  );
}

export default function App() {
  const [vehicleId, setVehicleId] = useState(VEHICLES[0].id);
  const [surfaceKey, setSurfaceKey] = useState('tarmac');
  const [controls, setControls] = useState({ throttle: 0, brake: 0, left: 0, right: 0 });
  const [telemetry, setTelemetry] = useState({ speedKmh: 0, driftDeg: 0 });
  const audio = useMemo(() => new TireAudioEngine(), []);

  const vehicle = VEHICLES.find((v) => v.id === vehicleId) || VEHICLES[0];
  const hold = (key, val) => () => {
    audio.unlock();
    setControls((c) => ({ ...c, [key]: val }));
  };

  return (
    <div style={{ width: '100vw', height: '100dvh', position: 'relative', fontFamily: 'system-ui' }}>
      <Canvas camera={{ position: [0, 6.5, 18], fov: 50 }}>
        <ProvingGround vehicle={vehicle} surfaceKey={surfaceKey} controls={controls} onTelemetry={setTelemetry} audio={audio} />
      </Canvas>

      <div style={{ position: 'absolute', top: 12, left: 12, right: 12, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
          {VEHICLES.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
        {Object.keys(SURFACES).map((k) => (
          <button key={k} onClick={() => setSurfaceKey(k)}>{SURFACES[k].label}</button>
        ))}
        <div style={{ background: 'rgba(15,23,42,0.85)', padding: '4px 10px', borderRadius: 6 }}>
          {telemetry.speedKmh.toFixed(0)} km/h | Drift {telemetry.driftDeg.toFixed(1)}°
        </div>
      </div>

      <div style={{ position: 'absolute', bottom: 28, left: 18, right: 18, display: 'flex', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onPointerDown={hold('left', 1)} onPointerUp={hold('left', 0)} onPointerLeave={hold('left', 0)}>LEFT</button>
          <button onPointerDown={hold('right', 1)} onPointerUp={hold('right', 0)} onPointerLeave={hold('right', 0)}>RIGHT</button>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onPointerDown={hold('brake', 1)} onPointerUp={hold('brake', 0)} onPointerLeave={hold('brake', 0)}>BRAKE</button>
          <button onPointerDown={hold('throttle', 1)} onPointerUp={hold('throttle', 0)} onPointerLeave={hold('throttle', 0)}>GAS</button>
        </div>
      </div>
    </div>
  );
}
