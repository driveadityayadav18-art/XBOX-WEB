import * as THREE from "three";

const VOLT_YELLOW = 0xd8f328;
const RING_DURATION = 0.17; // 170ms
const LASER_DURATION = 0.085; // 85ms
const EMISSIVE_DURATION = 0.14; // 140ms

const APERTURE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const APERTURE_FRAG = /* glsl */ `
  uniform float uProgress;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    if (uProgress <= 0.0 || uProgress >= 1.0) discard;

    float dist = length(vUv - 0.5) * 2.0;
    float edgeMask = smoothstep(1.0, 0.84, dist);

    // Expand sharply from ~0.9x to ~2.3x button collar radius
    float radius = mix(0.28, 0.78, 1.0 - pow(1.0 - uProgress, 2.2));
    float delta = dist - radius;

    // Razor-thin crisp aperture wave (zero blurry halo)
    float ring = exp(-pow(delta / 0.032, 2.0));
    float innerEdge = exp(-pow((delta + 0.015) / 0.022, 2.0));

    vec3 hotCore = vec3(1.0, 0.988, 0.878); // #FFFCE0
    vec3 col = mix(uColor, hotCore, clamp(innerEdge * 0.85, 0.0, 1.0));

    float fade = (1.0 - uProgress) * (1.0 - uProgress);
    float alpha = ring * edgeMask * fade * 1.25;
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(col * 1.35, alpha);
  }
`;

export type OpticalButtonVFXHandle = {
  group: THREE.Group;
  attachToButtons: (buttonNodes: (THREE.Object3D | undefined)[]) => void;
  triggerButton: (index: number) => void;
  getEmissiveBoost: (index: number) => number;
  update: (dt: number, live: boolean) => void;
  dispose: () => void;
};

export function createOpticalButtonVFX(): OpticalButtonVFXHandle {
  const group = new THREE.Group();
  group.visible = false;

  const quadGeo = new THREE.PlaneGeometry(0.28, 0.28, 1, 1);
  // Needle-thin 0.1mm laser-break spike aligned along +Z outward faceplate normal
  const laserGeo = new THREE.CylinderGeometry(0.0005, 0.0022, 0.13, 6);
  laserGeo.rotateX(Math.PI / 2);
  laserGeo.translate(0, 0, 0.065);

  const laserMat = new THREE.MeshBasicMaterial({
    color: 0xfffce0,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  const ringMats: THREE.ShaderMaterial[] = [];
  const ringMeshes: THREE.Mesh[] = [];
  const laserMeshes: THREE.Mesh[] = [];
  const timers = [-1, -1, -1, -1];
  const emissiveBoosts = [0, 0, 0, 0];

  const tmpBox = new THREE.Box3();
  const tmpCenter = new THREE.Vector3();

  for (let i = 0; i < 4; i++) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uProgress: { value: 0 },
        uColor: { value: new THREE.Color(VOLT_YELLOW) },
      },
      vertexShader: APERTURE_VERT,
      fragmentShader: APERTURE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const ring = new THREE.Mesh(quadGeo, mat);
    ring.visible = false;
    ring.frustumCulled = false;

    const laser = new THREE.Mesh(laserGeo, laserMat);
    laser.visible = false;
    laser.frustumCulled = false;

    ringMats.push(mat);
    ringMeshes.push(ring);
    laserMeshes.push(laser);
    group.add(ring, laser);
  }

  /**
   * Parents each button's optical ring + laser spike directly onto the button node
   * at its exact local geometry bounding-box centroid so it sits dead-center on A/B/X/Y.
   */
  const attachToButtons = (buttonNodes: (THREE.Object3D | undefined)[]) => {
    for (let i = 0; i < 4; i++) {
      const btnNode = buttonNodes[i];
      if (!btnNode) continue;

      let cx = 0;
      let cy = 0;
      let maxZ = 0.04;
      let hasBounds = false;

      btnNode.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        mesh.geometry.computeBoundingBox();
        const bb = mesh.geometry.boundingBox;
        if (!bb) return;
        if (!hasBounds) {
          tmpBox.copy(bb);
          hasBounds = true;
        } else {
          tmpBox.union(bb);
        }
      });

      if (hasBounds) {
        tmpBox.getCenter(tmpCenter);
        cx = tmpCenter.x;
        cy = tmpCenter.y;
        maxZ = tmpBox.max.z;
      }

      const ring = ringMeshes[i];
      const laser = laserMeshes[i];
      ring.removeFromParent();
      laser.removeFromParent();
      ring.position.set(cx, cy, maxZ + 0.004);
      laser.position.set(cx, cy, maxZ + 0.004);
      btnNode.add(ring, laser);
    }
  };

  const triggerButton = (index: number) => {
    if (index < 0 || index > 3) return;
    timers[index] = 0;
  };

  const getEmissiveBoost = (index: number) => emissiveBoosts[index] ?? 0;

  const update = (dt: number, live: boolean) => {
    if (!live) {
      group.visible = false;
      for (let i = 0; i < 4; i++) {
        timers[i] = -1;
        emissiveBoosts[i] = 0;
        ringMeshes[i].visible = false;
        laserMeshes[i].visible = false;
      }
      return;
    }

    let anyActive = false;
    for (let i = 0; i < 4; i++) {
      const t = timers[i];
      if (t < 0) {
        emissiveBoosts[i] = 0;
        ringMeshes[i].visible = false;
        laserMeshes[i].visible = false;
        continue;
      }

      const nextT = t + dt;
      timers[i] = nextT;

      if (nextT >= RING_DURATION && nextT >= EMISSIVE_DURATION) {
        timers[i] = -1;
        emissiveBoosts[i] = 0;
        ringMeshes[i].visible = false;
        laserMeshes[i].visible = false;
        continue;
      }

      anyActive = true;

      // 1. Flush Optical Aperture Ring (170ms)
      if (nextT < RING_DURATION) {
        ringMeshes[i].visible = true;
        ringMats[i].uniforms.uProgress.value = nextT / RING_DURATION;
      } else {
        ringMeshes[i].visible = false;
      }

      // 2. 0.1mm Optical Laser-Break Spike (85ms)
      if (nextT < LASER_DURATION) {
        const lp = nextT / LASER_DURATION;
        laserMeshes[i].visible = true;
        const stretch = lp < 0.25 ? lp / 0.25 : 1 - (lp - 0.25) / 0.75;
        laserMeshes[i].scale.set(1, 1, Math.max(0.01, stretch));
      } else {
        laserMeshes[i].visible = false;
      }

      // 3. Button Glyph Emissive Ignition (140ms exponential decay)
      emissiveBoosts[i] = nextT < EMISSIVE_DURATION ? Math.exp(-nextT / 0.045) * 1.6 : 0;
    }

    group.visible = anyActive;
  };

  const dispose = () => {
    quadGeo.dispose();
    laserGeo.dispose();
    laserMat.dispose();
    for (let i = 0; i < 4; i++) {
      ringMeshes[i].removeFromParent();
      laserMeshes[i].removeFromParent();
      ringMats[i].dispose();
    }
  };

  return {
    group,
    attachToButtons,
    triggerButton,
    getEmissiveBoost,
    update,
    dispose,
  };
}
