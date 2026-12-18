import * as THREE from "three";

const FLOOR_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FLOOR_FRAG = /* glsl */ `
  uniform float uMix;
  uniform float uPowerL;
  uniform float uPowerR;
  uniform float uBumperL;
  uniform float uBumperR;
  uniform vec2 uPoolXZ_L;
  uniform vec2 uPoolXZ_R;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  void main() {
    if (uMix < 0.005) discard;

    // Soft outer border fade so zero plane edges ever appear
    vec2 edgeD = abs(vUv - 0.5) * 2.0;
    float borderMask = smoothstep(1.0, 0.42, max(edgeD.x, edgeD.y));
    if (borderMask < 0.002) discard;

    // Grounded dark ambient occlusion contact shadow beneath controller center
    vec2 aoCoord = vWorldPos.xz * vec2(0.72, 1.18);
    float aoDist = length(aoCoord);
    float contactShadow = exp(-aoDist * aoDist * 1.45) * 0.58;

    // Subtle matte-obsidian sheen reflection gradient
    float sheen = exp(-aoDist * aoDist * 0.65) * 0.075;
    vec3 col = vec3(0.03, 0.038, 0.05) * (1.0 - contactShadow) + vec3(0.07, 0.09, 0.12) * sheen;

    // Real-time Volt Yellow (#D8F328) volumetric floor light spill under active LT / RT
    float rL = 0.58 + uPowerL * 0.34;
    float dL = length((vWorldPos.xz - uPoolXZ_L) * vec2(1.0, 1.25)) / rL;
    float spillL = exp(-dL * dL * 2.4) * uPowerL;

    float rR = 0.58 + uPowerR * 0.34;
    float dR = length((vWorldPos.xz - uPoolXZ_R) * vec2(1.0, 1.25)) / rR;
    float spillR = exp(-dR * dR * 2.4) * uPowerR;

    vec3 volt = vec3(0.847, 0.953, 0.157);
    vec3 hotVolt = vec3(1.0, 0.988, 0.878);
    col += mix(volt, hotVolt, 0.25) * (spillL + spillR) * 0.46;

    // Subtle Ice White (#E6F4FF) micro-glint across upper reflection zone on LB / RB click
    float dBumpL = length((vWorldPos.xz - uPoolXZ_L) * vec2(0.9, 1.5));
    float dBumpR = length((vWorldPos.xz - uPoolXZ_R) * vec2(0.9, 1.5));
    float glint = exp(-dBumpL * dBumpL * 3.2) * uBumperL + exp(-dBumpR * dBumpR * 3.2) * uBumperR;
    col += vec3(0.902, 0.957, 1.0) * glint * 0.22;

    float alpha = (contactShadow + sheen + (spillL + spillR) * 0.42 + glint * 0.18) * borderMask * uMix;
    if (alpha < 0.003) discard;

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.88));
  }
`;

export type StudioFloorVFXHandle = {
  mesh: THREE.Mesh;
  update: (
    liveMix: number,
    lt: number,
    rt: number,
    bumperL: number,
    bumperR: number,
    poolX_L: number,
    poolZ_L: number,
    poolX_R: number,
    poolZ_R: number
  ) => void;
  dispose: () => void;
};

export function createStudioFloorVFX(): StudioFloorVFXHandle {
  const geo = new THREE.PlaneGeometry(7.6, 5.2, 1, 1);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMix: { value: 0 },
      uPowerL: { value: 0 },
      uPowerR: { value: 0 },
      uBumperL: { value: 0 },
      uBumperR: { value: 0 },
      uPoolXZ_L: { value: new THREE.Vector2(-0.48, -0.1) },
      uPoolXZ_R: { value: new THREE.Vector2(0.48, -0.1) },
    },
    vertexShader: FLOOR_VERT,
    fragmentShader: FLOOR_FRAG,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, -1.15, 0);
  mesh.visible = false;
  mesh.frustumCulled = false;

  const update = (
    liveMix: number,
    lt: number,
    rt: number,
    bumperL: number,
    bumperR: number,
    poolX_L: number,
    poolZ_L: number,
    poolX_R: number,
    poolZ_R: number
  ) => {
    if (liveMix < 0.005) {
      mesh.visible = false;
      mat.uniforms.uMix.value = 0;
      return;
    }

    mesh.visible = true;
    mat.uniforms.uMix.value = liveMix;
    mat.uniforms.uPowerL.value = lt;
    mat.uniforms.uPowerR.value = rt;
    mat.uniforms.uBumperL.value = bumperL;
    mat.uniforms.uBumperR.value = bumperR;
    mat.uniforms.uPoolXZ_L.value.set(poolX_L, poolZ_L);
    mat.uniforms.uPoolXZ_R.value.set(poolX_R, poolZ_R);
  };

  const dispose = () => {
    geo.dispose();
    mat.dispose();
  };

  return { mesh, update, dispose };
}
