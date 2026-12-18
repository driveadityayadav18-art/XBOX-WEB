import * as THREE from "three";

const SPARK_COUNT = 50;
const VOLT_YELLOW = 0xd8f328;
const ICE_WHITE = 0xe6f4ff;
const HAPTIC_DURATION = 0.45;
const BUMPER_FLASH_DURATION = 0.12; // 120ms exponential decay

type Spark = {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
};

export type GripHapticUniforms = {
  uHapticL: { value: number };
  uHapticR: { value: number };
  uWavePhaseL: { value: number };
  uWavePhaseR: { value: number };
  uAnchorGripL: { value: THREE.Vector3 };
  uAnchorGripR: { value: THREE.Vector3 };
  uCtrlScale: { value: number };
};

export type HardwareVFXHandle = {
  group: THREE.Group;
  hapticUniforms: GripHapticUniforms;
  setThrusterAnchors: (leftLocal: THREE.Vector3, rightLocal: THREE.Vector3) => void;
  setBumperAnchors: (leftLocal: THREE.Vector3, rightLocal: THREE.Vector3) => void;
  triggerGripWave: (side: "L" | "R" | "both") => void;
  triggerBumperFlash: (side: "L" | "R") => void;
  getBumperFlash: (side: "L" | "R") => number;
  update: (
    dt: number,
    elapsed: number,
    lt: number,
    rt: number,
    live: boolean
  ) => void;
  dispose: () => void;
};

const CHEVRON_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CHEVRON_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uPower;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    if (uPower < 0.015) discard;

    float dx = abs(vUv.x - 0.5) * 2.0;

    // Soft outer UV fade so zero rectangular plane borders ever appear
    float horizMask = smoothstep(1.0, 0.24, dx);
    float topMask = smoothstep(1.0, 0.92, vUv.y);
    float bottomMask = smoothstep(0.0, 0.30, vUv.y);
    float edgeMask = horizMask * topMask * bottomMask;

    // Sleek concentrated nozzle core strictly inside upper jet throat (zero circular orb)
    float nozzleY = smoothstep(0.66, 0.94, vUv.y);
    float nozzleX = exp(-dx * dx * 8.0);
    float nozzleCore = nozzleY * nozzleX;

    // 4 downward-pointing V-shaped chevrons scrolling continuously downward
    float speed = 5.5 + uPower * 4.5;
    float chevronCoord = vUv.y * 4.0 - dx * 1.18 + uTime * speed;
    float f = fract(chevronCoord);
    float chevron = smoothstep(0.18, 0.42, f) * smoothstep(0.76, 0.48, f);
    float chevronBody = chevron * smoothstep(0.88, 0.12, dx) * smoothstep(0.05, 0.92, vUv.y);

    vec3 hotCore = vec3(1.0, 0.988, 0.878); // #FFFCE0
    vec3 col = mix(uColor, hotCore, clamp(nozzleCore * 0.9 + chevron * 0.35 * (1.0 - dx), 0.0, 1.0));

    float alpha = (nozzleCore * 1.1 + chevronBody * 1.05) * edgeMask * clamp(uPower * 1.2, 0.0, 1.0);
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(col * (1.15 + uPower * 0.65), alpha);
  }
`;

// Razor-thin Ice White (#E6F4FF) horizontal shoulder flash line for LB / RB
const BUMPER_FLASH_FRAG = /* glsl */ `
  uniform float uIntensity;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    if (uIntensity < 0.01) discard;
    float dx = abs(vUv.x - 0.5) * 2.0;
    float dy = abs(vUv.y - 0.5) * 2.0;
    float horizMask = smoothstep(1.0, 0.18, dx);
    float vertMask = smoothstep(1.0, 0.15, dy);
    float line = exp(-pow(dy / 0.14, 2.0));
    float alpha = line * horizMask * vertMask * uIntensity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uColor * 1.45, alpha);
  }
`;

function createChevronJet(): {
  group: THREE.Group;
  material: THREE.ShaderMaterial;
  geometry: THREE.PlaneGeometry;
} {
  const group = new THREE.Group();
  const width = 0.31;
  const height = 1.24;
  const geometry = new THREE.PlaneGeometry(width, height, 1, 1);
  geometry.translate(0, -height * 0.5, 0);

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPower: { value: 0 },
      uColor: { value: new THREE.Color(VOLT_YELLOW) },
    },
    vertexShader: CHEVRON_VERT,
    fragmentShader: CHEVRON_FRAG,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

  const planeA = new THREE.Mesh(geometry, material);
  planeA.rotation.y = Math.PI * 0.25;
  planeA.frustumCulled = false;

  const planeB = new THREE.Mesh(geometry, material);
  planeB.rotation.y = -Math.PI * 0.25;
  planeB.frustumCulled = false;

  group.add(planeA, planeB);
  group.visible = false;
  return { group, material, geometry };
}

function createBumperFlashLine(): {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  geometry: THREE.PlaneGeometry;
} {
  const geometry = new THREE.PlaneGeometry(0.44, 0.085, 1, 1);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uIntensity: { value: 0 },
      uColor: { value: new THREE.Color(ICE_WHITE) },
    },
    vertexShader: CHEVRON_VERT,
    fragmentShader: BUMPER_FLASH_FRAG,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.visible = false;
  mesh.frustumCulled = false;
  return { mesh, material, geometry };
}

/**
 * Injects 2 razor-thin hollow travelling Volt Yellow contour waves into grip shell materials.
 * Strict 0.0 interior fill and strict Left/Right side-masking (zero cross-bleeding).
 */
export function installGripHapticRipple(
  mat: THREE.MeshStandardMaterial,
  uniforms: GripHapticUniforms
): void {
  mat.customProgramCacheKey = () => "series-a-haptic-ripple-v2";
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHapticL = uniforms.uHapticL;
    shader.uniforms.uHapticR = uniforms.uHapticR;
    shader.uniforms.uWavePhaseL = uniforms.uWavePhaseL;
    shader.uniforms.uWavePhaseR = uniforms.uWavePhaseR;
    shader.uniforms.uAnchorGripL = uniforms.uAnchorGripL;
    shader.uniforms.uAnchorGripR = uniforms.uAnchorGripR;
    shader.uniforms.uCtrlScale = uniforms.uCtrlScale;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        varying vec3 vHapticWorldPos;
        varying float vHapticLocalX;
        `
      )
      .replace(
        "#include <worldpos_vertex>",
        /* glsl */ `
        #include <worldpos_vertex>
        vHapticWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vHapticLocalX = position.x;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `
        #include <common>
        uniform float uHapticL;
        uniform float uHapticR;
        uniform float uWavePhaseL;
        uniform float uWavePhaseR;
        uniform vec3 uAnchorGripL;
        uniform vec3 uAnchorGripR;
        uniform float uCtrlScale;
        varying vec3 vHapticWorldPos;
        varying float vHapticLocalX;
        `
      )
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `
        #include <emissivemap_fragment>
        if (uHapticL > 0.001 || uHapticR > 0.001) {
          float invScale = 1.0 / max(uCtrlScale, 0.0001);
          float fresnel = pow(1.0 - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), 2.0);
          float edgeBoost = 0.8 + 1.65 * fresnel;
          float waveEnergy = 0.0;

          // Strict hard side masks so Left (x < 0) and Right (x > 0) grips never cross-bleed
          float sideMaskL = smoothstep(0.02, -0.08, vHapticLocalX);
          float sideMaskR = smoothstep(-0.02, 0.08, vHapticLocalX);

          // 2 razor-thin hollow concentric contour rings with strict 0.0 interior fill
          if (uHapticL > 0.001 && sideMaskL > 0.001) {
            float dL = distance(vHapticWorldPos, uAnchorGripL) * invScale;
            float rL1 = uWavePhaseL * 0.82;
            float rL2 = max(0.0, rL1 - 0.09);
            float b1 = smoothstep(0.022, 0.0, abs(dL - rL1));
            float b2 = rL1 > 0.095 ? smoothstep(0.017, 0.0, abs(dL - rL2)) * 0.6 : 0.0;
            waveEnergy += (b1 * b1 + b2 * b2) * uHapticL * sideMaskL;
          }
          if (uHapticR > 0.001 && sideMaskR > 0.001) {
            float dR = distance(vHapticWorldPos, uAnchorGripR) * invScale;
            float rR1 = uWavePhaseR * 0.82;
            float rR2 = max(0.0, rR1 - 0.09);
            float b1 = smoothstep(0.022, 0.0, abs(dR - rR1));
            float b2 = rR1 > 0.095 ? smoothstep(0.017, 0.0, abs(dR - rR2)) * 0.6 : 0.0;
            waveEnergy += (b1 * b1 + b2 * b2) * uHapticR * sideMaskR;
          }

          totalEmissiveRadiance += vec3(0.847, 0.953, 0.157) * waveEnergy * edgeBoost * 1.9;
        }
        `
      );
  };
  mat.needsUpdate = true;
}

export function createHardwareVFX(): HardwareVFXHandle {
  const group = new THREE.Group();
  group.visible = false;

  const anchorL = new THREE.Vector3(-0.588, 0.468, -0.22);
  const anchorR = new THREE.Vector3(0.588, 0.468, -0.22);

  // 1. Scrolling GLSL Chevron Thruster Jets (pivoted at top nozzle lip, angled downward + ~15deg backward/outward)
  const jetL = createChevronJet();
  const jetR = createChevronJet();
  jetL.group.position.copy(anchorL);
  jetR.group.position.copy(anchorR);
  jetL.group.rotation.set(0.26, 0, -0.14);
  jetR.group.rotation.set(0.26, 0, 0.14);
  group.add(jetL.group, jetR.group);

  // 2. Ice White (#E6F4FF) horizontal shoulder flash lines for LB / RB
  const bumperFlashL = createBumperFlashLine();
  const bumperFlashR = createBumperFlashLine();
  bumperFlashL.mesh.position.set(-0.48, 0.675, 0.14);
  bumperFlashR.mesh.position.set(0.48, 0.675, 0.14);
  bumperFlashL.mesh.rotation.z = 0.12;
  bumperFlashR.mesh.rotation.z = -0.12;
  group.add(bumperFlashL.mesh, bumperFlashR.mesh);

  // 4. Thin Directional Spark Streaks (1 draw call, 50 elongated tapered needles — ZERO cubes)
  const sparkGeo = new THREE.CylinderGeometry(0.0024, 0.0005, 0.195, 4);
  const sparkMat = new THREE.MeshBasicMaterial({
    color: VOLT_YELLOW,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const instancedSparks = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_COUNT);
  instancedSparks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  instancedSparks.frustumCulled = false;
  group.add(instancedSparks);

  const sparks: Spark[] = Array.from({ length: SPARK_COUNT }, () => ({
    active: false,
    life: 0,
    maxLife: 0.25,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    scale: 0,
  }));

  // 5. Surface-Hugging Grip Haptic Ripple Uniforms
  const hapticUniforms: GripHapticUniforms = {
    uHapticL: { value: 0 },
    uHapticR: { value: 0 },
    uWavePhaseL: { value: 0 },
    uWavePhaseR: { value: 0 },
    uAnchorGripL: { value: new THREE.Vector3() },
    uAnchorGripR: { value: new THREE.Vector3() },
    uCtrlScale: { value: 1 },
  };

  let waveTimeL = -1;
  let waveTimeR = -1;
  let bumperTimeL = -1;
  let bumperTimeR = -1;
  let bumperLevelL = 0;
  let bumperLevelR = 0;

  // Hoisted scratch Object3D — zero allocations inside update()
  const dummy = new THREE.Object3D();
  let sparkCursor = 0;

  const spawnSpark = (x: number, y: number, z: number, vx: number, vy: number, vz: number) => {
    const s = sparks[sparkCursor];
    sparkCursor = (sparkCursor + 1) % SPARK_COUNT;
    s.active = true;
    s.life = 0;
    s.maxLife = 0.22 + Math.random() * 0.18;
    s.x = x;
    s.y = y;
    s.z = z;
    s.vx = vx;
    s.vy = vy;
    s.vz = vz;
    s.scale = 0.75 + Math.random() * 0.65;
  };

  const setThrusterAnchors = (leftLocal: THREE.Vector3, rightLocal: THREE.Vector3) => {
    anchorL.copy(leftLocal);
    anchorR.copy(rightLocal);
    jetL.group.position.copy(anchorL);
    jetR.group.position.copy(anchorR);
  };

  const setBumperAnchors = (leftLocal: THREE.Vector3, rightLocal: THREE.Vector3) => {
    bumperFlashL.mesh.position.set(leftLocal.x, leftLocal.y + 0.04, leftLocal.z);
    bumperFlashR.mesh.position.set(rightLocal.x, rightLocal.y + 0.04, rightLocal.z);
  };

  const triggerGripWave = (side: "L" | "R" | "both") => {
    if (side === "L" || side === "both") waveTimeL = 0;
    if (side === "R" || side === "both") waveTimeR = 0;
  };

  const triggerBumperFlash = (side: "L" | "R") => {
    if (side === "L") bumperTimeL = 0;
    else bumperTimeR = 0;
  };

  const getBumperFlash = (side: "L" | "R") => (side === "L" ? bumperLevelL : bumperLevelR);

  const update = (
    dt: number,
    elapsed: number,
    lt: number,
    rt: number,
    live: boolean
  ) => {
    if (!live) {
      group.visible = false;
      jetL.group.visible = false;
      jetR.group.visible = false;
      bumperFlashL.mesh.visible = false;
      bumperFlashR.mesh.visible = false;
      hapticUniforms.uHapticL.value = 0;
      hapticUniforms.uHapticR.value = 0;
      waveTimeL = -1;
      waveTimeR = -1;
      bumperTimeL = -1;
      bumperTimeR = -1;
      bumperLevelL = 0;
      bumperLevelR = 0;
      return;
    }

    group.visible = true;

    // Update GLSL Chevron Jets anchored strictly at Trigger_LT / Trigger_RT underside lip
    if (lt >= 0.015) {
      jetL.group.visible = true;
      jetL.group.scale.set(0.85 + lt * 0.25, 0.25 + lt * 0.75, 0.85 + lt * 0.25);
      jetL.material.uniforms.uTime.value = elapsed;
      jetL.material.uniforms.uPower.value = lt;
    } else {
      jetL.group.visible = false;
      jetL.material.uniforms.uPower.value = 0;
    }

    if (rt >= 0.015) {
      jetR.group.visible = true;
      jetR.group.scale.set(0.85 + rt * 0.25, 0.25 + rt * 0.75, 0.85 + rt * 0.25);
      jetR.material.uniforms.uTime.value = elapsed;
      jetR.material.uniforms.uPower.value = rt;
    } else {
      jetR.group.visible = false;
      jetR.material.uniforms.uPower.value = 0;
    }

    // Update Ice White LB / RB Shoulder Flashes (120ms exponential decay)
    if (bumperTimeL >= 0) {
      bumperTimeL += dt;
      if (bumperTimeL >= BUMPER_FLASH_DURATION) {
        bumperTimeL = -1;
        bumperLevelL = 0;
        bumperFlashL.mesh.visible = false;
      } else {
        bumperLevelL = Math.exp(-bumperTimeL / 0.042);
        bumperFlashL.mesh.visible = true;
        bumperFlashL.material.uniforms.uIntensity.value = bumperLevelL;
      }
    }
    if (bumperTimeR >= 0) {
      bumperTimeR += dt;
      if (bumperTimeR >= BUMPER_FLASH_DURATION) {
        bumperTimeR = -1;
        bumperLevelR = 0;
        bumperFlashR.mesh.visible = false;
      } else {
        bumperLevelR = Math.exp(-bumperTimeR / 0.042);
        bumperFlashR.mesh.visible = true;
        bumperFlashR.material.uniforms.uIntensity.value = bumperLevelR;
      }
    }

    // Emit downward-backward-outward needle sparks strictly from the trigger underside origin
    if (lt > 0.1) {
      const countL = lt > 0.55 ? 2 : 1;
      for (let c = 0; c < countL; c++) {
        if (Math.random() < lt * 0.9) {
          spawnSpark(
            anchorL.x + (Math.random() - 0.5) * 0.05,
            anchorL.y - 0.02,
            anchorL.z + (Math.random() - 0.5) * 0.04,
            -(0.32 + Math.random() * 0.28),
            -2.3 - lt * 2.5,
            -(0.62 + lt * 0.65) + (Math.random() - 0.5) * 0.22
          );
        }
      }
    }
    if (rt > 0.1) {
      const countR = rt > 0.55 ? 2 : 1;
      for (let c = 0; c < countR; c++) {
        if (Math.random() < rt * 0.9) {
          spawnSpark(
            anchorR.x + (Math.random() - 0.5) * 0.05,
            anchorR.y - 0.02,
            anchorR.z + (Math.random() - 0.5) * 0.04,
            0.32 + Math.random() * 0.28,
            -2.3 - rt * 2.5,
            -(0.62 + rt * 0.65) + (Math.random() - 0.5) * 0.22
          );
        }
      }
    }

    // Update instanced tapered needle streaks
    for (let i = 0; i < SPARK_COUNT; i++) {
      const sp = sparks[i];
      if (!sp.active) {
        dummy.position.set(0, -999, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        instancedSparks.setMatrixAt(i, dummy.matrix);
        continue;
      }

      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        sp.active = false;
        dummy.position.set(0, -999, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        instancedSparks.setMatrixAt(i, dummy.matrix);
        continue;
      }

      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      sp.vy -= 1.8 * dt;

      const t = sp.life / sp.maxLife;
      const sc = sp.scale * (1 - t);
      dummy.position.set(sp.x, sp.y, sp.z);
      dummy.rotation.set(0.26, 0, -sp.vx * 0.22);
      dummy.scale.set(sc, sc * (0.8 + (1 - t) * 0.5), sc);
      dummy.updateMatrix();
      instancedSparks.setMatrixAt(i, dummy.matrix);
    }
    instancedSparks.instanceMatrix.needsUpdate = true;

    // Update surface-hugging grip haptic ripple phases (0.45s fade)
    if (waveTimeL >= 0) {
      waveTimeL += dt;
      if (waveTimeL >= HAPTIC_DURATION) {
        waveTimeL = -1;
        hapticUniforms.uHapticL.value = 0;
        hapticUniforms.uWavePhaseL.value = 0;
      } else {
        const p = waveTimeL / HAPTIC_DURATION;
        hapticUniforms.uWavePhaseL.value = p;
        hapticUniforms.uHapticL.value = (1 - p) * (1 - p);
      }
    }
    if (waveTimeR >= 0) {
      waveTimeR += dt;
      if (waveTimeR >= HAPTIC_DURATION) {
        waveTimeR = -1;
        hapticUniforms.uHapticR.value = 0;
        hapticUniforms.uWavePhaseR.value = 0;
      } else {
        const p = waveTimeR / HAPTIC_DURATION;
        hapticUniforms.uWavePhaseR.value = p;
        hapticUniforms.uHapticR.value = (1 - p) * (1 - p);
      }
    }
  };

  const dispose = () => {
    jetL.geometry.dispose();
    jetL.material.dispose();
    jetR.geometry.dispose();
    jetR.material.dispose();
    bumperFlashL.geometry.dispose();
    bumperFlashL.material.dispose();
    bumperFlashR.geometry.dispose();
    bumperFlashR.material.dispose();
    sparkGeo.dispose();
    sparkMat.dispose();
  };

  return {
    group,
    hapticUniforms,
    setThrusterAnchors,
    setBumperAnchors,
    triggerGripWave,
    triggerBumperFlash,
    getBumperFlash,
    update,
    dispose,
  };
}
