import * as THREE from "three";
import { clamp, smooth } from "../../lib/store";
import { scrollMotionRef } from "../SmoothScroll";

export type AtmosphericStageHandle = {
  update: (dt: number, elapsed: number, s: number, ptrX: number, ptrY: number, camera: THREE.PerspectiveCamera) => void;
  dispose: () => void;
};

function createSoftDotTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.45, "rgba(255,255,255,0.45)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 4-plane 3D atmospheric parallax stack:
 * - Plane 1 (z = -4.5 / CSS z-0): User-provided .webp sky/cloud backdrop
 * - Plane 2 (z = -2.0): Midground 3D cumulus cloud bank behind controller
 * - Plane 3 (z = 0.0): Xbox Series A 3D controller (between PRECISION & foreground wisps)
 * - Plane 4 (z = +1.15): Foreground sunlit cumulus puff wrapping around controller's lower-right grip
 */
export function createAtmosphericStage(scene: THREE.Scene): AtmosphericStageHandle {
  scene.background = null;

  const group = new THREE.Group();
  scene.add(group);

  const loader = new THREE.TextureLoader();
  const loadTex = (url: string) => {
    const t = loader.load(url);
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  };

  const midBankTex = loadTex("/images/clouds/cloud-bank-mid.png");
  const frontWispTex = loadTex("/images/clouds/cloud-wisps-front.png");
  const dotTex = createSoftDotTexture();

  // Plane 2: Midground 3D cumulus cloud bank (z = -2.0, behind controller & below PRECISION)
  const backCloudGeo = new THREE.PlaneGeometry(14.5, 8.1);
  const backCloudMat = new THREE.MeshBasicMaterial({
    map: midBankTex,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    opacity: 0.72,
  });
  const backCloud = new THREE.Mesh(backCloudGeo, backCloudMat);
  backCloud.position.set(0, -1.16, -2.0);
  group.add(backCloud);

  // Plane 4: Foreground sunlit cumulus cloud puff IN FRONT of controller's right grip (z = +1.15)
  const frontWispGeo = new THREE.PlaneGeometry(2.35, 1.70);
  const frontWispMat = new THREE.MeshBasicMaterial({
    map: frontWispTex,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    opacity: 0.74,
  });
  const frontWisp = new THREE.Mesh(frontWispGeo, frontWispMat);
  frontWisp.position.set(0.64, -0.53, 1.15);
  group.add(frontWisp);

  // 35 subtle slow-drifting 3D atmospheric dust motes
  const MOTE_COUNT = 35;
  const motePositions = new Float32Array(MOTE_COUNT * 3);
  const moteBase = new Float32Array(MOTE_COUNT * 3);
  const motePhase = new Float32Array(MOTE_COUNT);
  for (let i = 0; i < MOTE_COUNT; i++) {
    const bx = (Math.random() - 0.5) * 6.4;
    const by = (Math.random() - 0.5) * 3.6;
    const bz = -2.2 + Math.random() * 3.6;
    moteBase[i * 3] = bx;
    moteBase[i * 3 + 1] = by;
    moteBase[i * 3 + 2] = bz;
    motePositions[i * 3] = bx;
    motePositions[i * 3 + 1] = by;
    motePositions[i * 3 + 2] = bz;
    motePhase[i] = Math.random() * Math.PI * 2;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute("position", new THREE.BufferAttribute(motePositions, 3));
  const moteMat = new THREE.PointsMaterial({
    map: dotTex,
    size: 0.055,
    transparent: true,
    depthWrite: false,
    opacity: 0.22,
    color: 0xffffff,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  group.add(motes);

  let camX = 0;
  let camY = 0;
  let backBaseX = 0;
  let frontBaseX = 0;

  const update = (
    dt: number,
    elapsed: number,
    s: number,
    ptrX: number,
    ptrY: number,
    camera: THREE.PerspectiveCamera,
  ) => {
    // Active 3D camera parallax across all Z-depths (-4.5, -2.0, 0.0, +1.25)
    camX = THREE.MathUtils.damp(camX, ptrX * 0.38, 5.5, dt);
    camY = THREE.MathUtils.damp(camY, -ptrY * 0.22, 5.5, dt);
    camera.position.x = camX;
    camera.position.y = camY;
    camera.lookAt(0, 0, 0);

    // Midground clouds: rich in Hero (s=0), fades out cleanly before Zero Drift (s=1), returns softly in Reserve (s=4)
    const heroBackWeight = clamp(1 - smooth(0.35, 0.90, s));
    const reserveBackWeight = smooth(3.35, 4.0, s) * 0.65;
    const backWeight = Math.max(heroBackWeight, reserveBackWeight);

    // Foreground right-grip cumulus puff: 0.74 in Hero, smoothly fading to 0.0 entering Zero Drift
    const frontWeight = clamp(1 - smooth(0.15, 0.65, s));

    // Continuous subtle horizontal drift
    backBaseX += 0.016 * dt;
    if (backBaseX > 0.6) backBaseX = -0.6;
    frontBaseX -= 0.008 * dt;
    if (frontBaseX < -0.14) frontBaseX = 0.14;

    const scrollDrop = smooth(0.35, 0.90, s) * (1 - smooth(3.35, 4.0, s)) * 1.45;
    const reserveLift = smooth(3.35, 4.0, s) * 0.14;
    const velBackY = clamp(scrollMotionRef.smoothedVelocity * 0.0055, -0.2, 0.2);
    const velFrontY = clamp(scrollMotionRef.smoothedVelocity * 0.0095, -0.28, 0.28);

    backCloudMat.opacity = 0.68 * backWeight;
    backCloud.position.x = backBaseX - ptrX * 0.16;
    backCloud.position.y = -1.16 - scrollDrop + reserveLift + velBackY;
    backCloud.visible = backCloudMat.opacity > 0.005;

    frontWispMat.opacity = 0.74 * frontWeight;
    frontWisp.position.x = 0.64 + frontBaseX + ptrX * 0.24;
    frontWisp.position.y = -0.53 - smooth(0, 0.65, s) * 0.42 + velFrontY;
    frontWisp.visible = frontWispMat.opacity > 0.005;

    const moteWeight = Math.max(clamp(1 - smooth(1.1, 1.65, s)), smooth(3.35, 4.0, s) * 0.5);
    moteMat.opacity = 0.22 * moteWeight;
    motes.visible = moteWeight > 0.01;
    if (motes.visible) {
      const posAttr = moteGeo.getAttribute("position") as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < MOTE_COUNT; i++) {
        const p = motePhase[i];
        arr[i * 3] = moteBase[i * 3] + Math.sin(elapsed * 0.25 + p) * 0.14;
        arr[i * 3 + 1] = moteBase[i * 3 + 1] + Math.cos(elapsed * 0.2 + p * 1.3) * 0.12;
      }
      posAttr.needsUpdate = true;
    }
  };

  const dispose = () => {
    scene.remove(group);
    backCloudGeo.dispose();
    backCloudMat.dispose();
    frontWispGeo.dispose();
    frontWispMat.dispose();
    moteGeo.dispose();
    moteMat.dispose();
    midBankTex.dispose();
    frontWispTex.dispose();
    dotTex.dispose();
  };

  return { update, dispose };
}
