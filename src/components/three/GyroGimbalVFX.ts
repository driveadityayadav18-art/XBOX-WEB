import * as THREE from "three";

const VOLT_YELLOW = 0xd8f328;
const GIMBAL_RADIUS = 1.42;

export type GyroGimbalVFXHandle = {
  group: THREE.Group;
  update: (dt: number, enabled: boolean, pitchRad: number, rollRad: number, yawRad: number) => void;
  dispose: () => void;
};

export function createGyroGimbalVFX(): GyroGimbalVFXHandle {
  const group = new THREE.Group();
  group.visible = false;

  // 1. Outer Horizon Ring (hairline thin white, 96 segments)
  const ringSegs = 96;
  const ringPts = new Float32Array(ringSegs * 3);
  for (let i = 0; i < ringSegs; i++) {
    const a = (i / ringSegs) * Math.PI * 2;
    ringPts[i * 3] = Math.cos(a) * GIMBAL_RADIUS;
    ringPts[i * 3 + 1] = Math.sin(a) * GIMBAL_RADIUS;
    ringPts[i * 3 + 2] = 0;
  }
  const horizonGeo = new THREE.BufferGeometry();
  horizonGeo.setAttribute("position", new THREE.BufferAttribute(ringPts, 3));
  const horizonMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const horizonRing = new THREE.LineLoop(horizonGeo, horizonMat);
  group.add(horizonRing);

  // 2. 36 Procedural Degree Tick Marks (1 draw call via LineSegments)
  const tickCount = 36;
  const tickPts = new Float32Array(tickCount * 2 * 3);
  for (let i = 0; i < tickCount; i++) {
    const a = (i / tickCount) * Math.PI * 2;
    const isCardinal = i % 9 === 0;
    const innerR = GIMBAL_RADIUS - (isCardinal ? 0.085 : 0.042);
    const outerR = GIMBAL_RADIUS + 0.012;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    tickPts[i * 6] = cos * innerR;
    tickPts[i * 6 + 1] = sin * innerR;
    tickPts[i * 6 + 2] = 0;
    tickPts[i * 6 + 3] = cos * outerR;
    tickPts[i * 6 + 4] = sin * outerR;
    tickPts[i * 6 + 5] = 0;
  }
  const ticksGeo = new THREE.BufferGeometry();
  ticksGeo.setAttribute("position", new THREE.BufferAttribute(tickPts, 3));
  const ticksMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const ticksMesh = new THREE.LineSegments(ticksGeo, ticksMat);
  group.add(ticksMesh);

  // 3. Live Roll Indicator Arc (hairline #D8F328 tracking roll angle)
  const arcSegs = 28;
  const rollArcPts = new Float32Array((arcSegs + 1) * 3);
  for (let i = 0; i <= arcSegs; i++) {
    const a = Math.PI * 0.5 + ((i / arcSegs) - 0.5) * 0.55;
    rollArcPts[i * 3] = Math.cos(a) * (GIMBAL_RADIUS + 0.045);
    rollArcPts[i * 3 + 1] = Math.sin(a) * (GIMBAL_RADIUS + 0.045);
    rollArcPts[i * 3 + 2] = 0;
  }
  const rollArcGeo = new THREE.BufferGeometry();
  rollArcGeo.setAttribute("position", new THREE.BufferAttribute(rollArcPts, 3));
  const voltLineMat = new THREE.LineBasicMaterial({
    color: VOLT_YELLOW,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const rollArc = new THREE.Line(rollArcGeo, voltLineMat);
  group.add(rollArc);

  // 4. Live Pitch Indicator Arc (hairline #D8F328 on horizontal meridian)
  const pitchArcPts = new Float32Array((arcSegs + 1) * 3);
  for (let i = 0; i <= arcSegs; i++) {
    const a = ((i / arcSegs) - 0.5) * 0.48;
    pitchArcPts[i * 3] = 0;
    pitchArcPts[i * 3 + 1] = Math.sin(a) * (GIMBAL_RADIUS + 0.045);
    pitchArcPts[i * 3 + 2] = Math.cos(a) * (GIMBAL_RADIUS + 0.045);
  }
  const pitchArcGeo = new THREE.BufferGeometry();
  pitchArcGeo.setAttribute("position", new THREE.BufferAttribute(pitchArcPts, 3));
  const pitchArc = new THREE.Line(pitchArcGeo, voltLineMat);
  group.add(pitchArc);

  let fade = 0;

  const update = (dt: number, enabled: boolean, pitchRad: number, rollRad: number, yawRad: number) => {
    fade = THREE.MathUtils.damp(fade, enabled ? 1 : 0, 8, dt);
    if (fade < 0.01) {
      group.visible = false;
      return;
    }

    group.visible = true;
    horizonMat.opacity = 0.16 * fade;
    ticksMat.opacity = 0.24 * fade;
    voltLineMat.opacity = 0.88 * fade;

    // Subtle yaw alignment on outer ring + live roll/pitch tracking on Volt Yellow arcs
    ticksMesh.rotation.z = yawRad * 0.25;
    rollArc.rotation.z = rollRad;
    pitchArc.rotation.x = pitchRad;
  };

  const dispose = () => {
    horizonGeo.dispose();
    horizonMat.dispose();
    ticksGeo.dispose();
    ticksMat.dispose();
    rollArcGeo.dispose();
    pitchArcGeo.dispose();
    voltLineMat.dispose();
  };

  return { group, update, dispose };
}
