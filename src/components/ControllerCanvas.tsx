import { useEffect, useRef } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import dracoJs from "three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url";
import dracoWasm from "three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import modelUrl from "../../series-a-exploded.glb?url";
import { clamp, lerp, samplePose, smooth, store } from "../lib/store";
import { createAtmosphericStage } from "./three/AtmosphericStage";
import { createHardwareVFX, installGripHapticRipple } from "./three/HardwareVFX";
import { createOpticalButtonVFX } from "./three/OpticalButtonVFX";
import { createGyroGimbalVFX } from "./three/GyroGimbalVFX";
import { createStudioFloorVFX } from "./three/StudioFloorVFX";
import { soundEngine } from "../lib/soundEngine";
import { scrollMotionRef } from "./SmoothScroll";
import {
  triggerButtonRumble,
  triggerRumble,
  updateContinuousTriggerRumble,
} from "../hooks/useGamepad";
import { gyroStateRef, updateVirtualGyro } from "../lib/webHidGyro";

const FACE_BUTTONS: Record<string, { index: number; color: string }> = {
  Button_A: { index: 0, color: "#58c947" },
  Button_B: { index: 1, color: "#ea433a" },
  Button_X: { index: 2, color: "#3d9df0" },
  Button_Y: { index: 3, color: "#f6c624" },
};

const HIGHLIGHT_GROUPS: Record<string, string[]> = {
  hall: ["HallEffect_Module_L", "HallEffect_Module_R"],
  optical: ["Optical_Switches"],
  polling: ["Main_MCU_Chip", "USB_C_Port"],
};
const HIGHLIGHT_KEYS = Object.keys(HIGHLIGHT_GROUPS);
const ZERO_AXES = [0, 0, 0, 0];
const ZERO_BUTTONS = new Array(17).fill(0) as number[];

type Rest = { p: THREE.Vector3; r: THREE.Euler };

export default function ControllerCanvas({ onReady }: { onReady?: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current!;
    let disposed = false;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
      stencil: false,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.cssText = "width:100%;height:100%;display:block;";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = null;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();

    // Dedicated Dark Obsidian Softbox environment (1 crisp overhead white softbox + cool side rims)
    const softboxScene = new THREE.Scene();
    softboxScene.background = new THREE.Color(0x0b0d10);
    const overheadSoftbox = new THREE.Mesh(
      new THREE.PlaneGeometry(8.5, 3.2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.2, 3.2), side: THREE.DoubleSide })
    );
    overheadSoftbox.position.set(0, 5.2, 0.8);
    overheadSoftbox.rotation.x = Math.PI / 2;
    softboxScene.add(overheadSoftbox);
    const sideRimL = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, 5.2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.85, 1.05, 1.28), side: THREE.DoubleSide })
    );
    sideRimL.position.set(-5.4, 1.4, -2.0);
    sideRimL.rotation.y = Math.PI / 2.6;
    softboxScene.add(sideRimL);
    const sideRimR = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, 5.2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.85, 1.05, 1.28), side: THREE.DoubleSide })
    );
    sideRimR.position.set(5.4, 1.4, -2.0);
    sideRimR.rotation.y = -Math.PI / 2.6;
    softboxScene.add(sideRimR);
    const darkStudioEnvTex = pmrem.fromScene(softboxScene, 0.03).texture;
    overheadSoftbox.geometry.dispose();
    (overheadSoftbox.material as THREE.Material).dispose();
    sideRimL.geometry.dispose();
    (sideRimL.material as THREE.Material).dispose();
    sideRimR.geometry.dispose();
    (sideRimR.material as THREE.Material).dispose();

    scene.environment = envTex;
    scene.environmentIntensity = 0.72;

    const FOV = 26;
    const DIST = 9;
    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60);
    camera.position.set(0, 0, DIST);

    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(-3.2, 4.2, 4.8);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xdbeafe, 0.9);
    fill.position.set(3.5, 1.8, 3.0);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0xdbeafe, 2.2);
    rim.position.set(1.0, 3.8, -4.5);
    scene.add(rim);
    const bounce = new THREE.DirectionalLight(0xede6d8, 0.6);
    bounce.position.set(2.5, -3.0, 2.5);
    scene.add(bounce);
    const pcbFill = new THREE.DirectionalLight(0xfff2cc, 0);
    pcbFill.position.set(3.8, 1.4, 2.0);
    scene.add(pcbFill);
    const rearRim = new THREE.DirectionalLight(0xfffcf5, 0);
    rearRim.position.set(1.6, 2.2, 4.5);
    scene.add(rearRim);
    const sweepLight = new THREE.DirectionalLight(0xf6ffba, 0);
    sweepLight.position.set(-4.5, 2.4, 3.6);
    scene.add(sweepLight);
    const coolSlateRim = new THREE.DirectionalLight(0x6d859e, 0);
    coolSlateRim.position.set(-1.5, 2.6, -4.6);
    scene.add(coolSlateRim);

    const atmosphere = createAtmosphericStage(scene);

    const holder = new THREE.Group();
    scene.add(holder);
    holder.visible = false;

    // Hairline aerospace 3D gimbal (Live Input Mode + Gyro ON only)
    const gyroGimbalVFX = createGyroGimbalVFX();
    holder.add(gyroGimbalVFX.group);

    // Gyro orientation base -> Additive recoil (LT/RT + ABXY) -> Controller + local VFX
    const gyroBaseGroup = new THREE.Group();
    holder.add(gyroBaseGroup);

    const physicsGroup = new THREE.Group();
    gyroBaseGroup.add(physicsGroup);

    const hardwareVFX = createHardwareVFX();
    physicsGroup.add(hardwareVFX.group);

    const opticalVFX = createOpticalButtonVFX();
    physicsGroup.add(opticalVFX.group);

    // Matte-Obsidian Reflective Studio Floor with Live Thruster Light Spill (Live Input Mode only)
    const studioFloorVFX = createStudioFloorVFX();
    scene.add(studioFloorVFX.mesh);

    // ---- model state --------------------------------------------------------
    let modelLoaded = false;
    let mixer: THREE.AnimationMixer | null = null;
    const actions: Record<string, THREE.AnimationAction> = {};
    const nodes: Record<string, THREE.Object3D> = {};
    const thrusterOriginL = new THREE.Vector3(-0.588, 0.468, -0.22);
    const thrusterOriginR = new THREE.Vector3(0.588, 0.468, -0.22);
    let anchorGripL: THREE.Object3D | null = null;
    let anchorGripR: THREE.Object3D | null = null;
    const fallbackGripL = new THREE.Vector3(-0.725, -0.335, -0.061);
    const fallbackGripR = new THREE.Vector3(0.725, -0.335, -0.061);
    const scratchAnchorL = new THREE.Vector3();
    const scratchAnchorR = new THREE.Vector3();
    const scratchPoolL = new THREE.Vector3();
    const scratchPoolR = new THREE.Vector3();
    const rest: Record<string, Rest> = {};
    const fadeMats: { mat: THREE.Material; baseTransparent: boolean; baseOpacity: number; baseDepthWrite: boolean }[] = [];
    const seenMats = new Set<THREE.Material>();
    const faceMats: { mat: THREE.MeshStandardMaterial; base: THREE.Color; target: THREE.Color }[] = [];
    const abxyMats: THREE.MeshStandardMaterial[][] = [[], [], [], []];
    const bumperMatsL: THREE.MeshStandardMaterial[] = [];
    const bumperMatsR: THREE.MeshStandardMaterial[] = [];
    const glowMats: Record<string, THREE.MeshStandardMaterial[]> = {};
    const glowValue: Record<string, number> = { hall: 0, optical: 0, polling: 0 };
    const applied = {
      axes: [0, 0, 0, 0],
      buttons: new Array(19).fill(0) as number[],
      lock: 0,
      ltPull: 0,
      rtPull: 0,
      lbPress: 0,
      rbPress: 0,
      paddleL: 0,
      paddleR: 0,
    };
    const prevButtons = new Array(19).fill(0) as number[];
    let prevLTBottom = false;
    let prevRTBottom = false;
    let lastHapticAt = -1;
    let lastBootScanAt = -1;
    let prevLive = false;
    let liveMix = 0;

    const INTERACTIVE_NODE_TO_BTN: Record<string, number> = {
      Button_A: 0,
      Button_B: 1,
      Button_X: 2,
      Button_Y: 3,
      Bumper_LB: 4,
      Bumper_RB: 5,
      Trigger_LT: 6,
      Trigger_RT: 7,
      Button_View: 8,
      Button_Menu: 9,
      LeftStick: 10,
      RightStick: 11,
      DPad: 12,
      Button_Xbox: 16,
      Paddle_L: 17,
      Paddle_R: 18,
    };

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const interactiveTargets: THREE.Object3D[] = [];
    let activePointerBtn = -1;
    let pointerDirty = false;
    let lastClientX = 0;
    let lastClientY = 0;
    let lastRaycastAt = 0;
    let canvasRect = renderer.domElement.getBoundingClientRect();

    const findInteractiveNode = (obj: THREE.Object3D | null): string | null => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (cur.name && (cur.name in INTERACTIVE_NODE_TO_BTN || cur.name === "TriggerLock_L" || cur.name === "TriggerLock_R")) {
          return cur.name;
        }
        cur = cur.parent;
      }
      return null;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!store.live || !modelLoaded) {
        if (store.hoveredNode !== null) {
          store.hoveredNode = null;
          document.body.style.cursor = "";
        }
        return;
      }
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      pointerDirty = true;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!store.live || !modelLoaded || interactiveTargets.length === 0) return;
      soundEngine.unlock();
      pointerNdc.x = ((e.clientX - canvasRect.left) / (canvasRect.width || 1)) * 2 - 1;
      pointerNdc.y = -((e.clientY - canvasRect.top) / (canvasRect.height || 1)) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(interactiveTargets, true);
      for (let i = 0; i < hits.length; i++) {
        const name = findInteractiveNode(hits[i].object);
        if (name) {
          if (name === "TriggerLock_L" || name === "TriggerLock_R") {
            store.hairTrigger = !store.hairTrigger;
            soundEngine.playTriggerStop(store.hairTrigger);
            triggerRumble(0.3, 0.5, 65, false);
            hardwareVFX.triggerGripWave(name === "TriggerLock_L" ? "L" : "R");
            return;
          }
          const idx = INTERACTIVE_NODE_TO_BTN[name];
          if (idx !== undefined) {
            activePointerBtn = idx;
            store.pointerButtons[idx] = 1;
            return;
          }
        }
      }
    };

    const onPointerUp = () => {
      if (activePointerBtn >= 0) {
        store.pointerButtons[activePointerBtn] = 0;
        activePointerBtn = -1;
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointerup", onPointerUp);

    const NAMES = [
      "LeftStick", "RightStick", "Button_A", "Button_B", "Button_X", "Button_Y",
      "Button_Menu", "Button_View", "Button_Xbox", "DPad", "Bumper_LB", "Bumper_RB",
      "Trigger_LT", "Trigger_RT", "TriggerLock_L", "TriggerLock_R", "Paddle_L", "Paddle_R",
    ];

    const draco = new DRACOLoader();
    draco.setDecoderPath({ js: dracoJs, wasm: dracoWasm } as unknown as string);
    const gltfLoader = new GLTFLoader();
    gltfLoader.setDRACOLoader(draco);
    gltfLoader.load(
      modelUrl,
      (gltf) => {
        if (disposed) return;
        const root = gltf.scene;
        root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(root);
        const center = box.getCenter(new THREE.Vector3());
        root.position.sub(center);
        physicsGroup.add(root);
        root.updateMatrixWorld(true);

        root.traverse((o) => {
          if (o.name) {
            nodes[o.name] = o;
          }
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            m.frustumCulled = false;
          }
        });

        // Compute exact trigger-exit anchors strictly at bottom-rear underside lip of Trigger_LT / Trigger_RT
        const computeTriggerUnderside = (node: THREE.Object3D | undefined, out: THREE.Vector3) => {
          if (!node) return;
          const bb = new THREE.Box3();
          const c = new THREE.Vector3();
          let has = false;
          node.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh || !mesh.geometry) return;
            mesh.geometry.computeBoundingBox();
            if (!mesh.geometry.boundingBox) return;
            if (!has) {
              bb.copy(mesh.geometry.boundingBox);
              has = true;
            } else {
              bb.union(mesh.geometry.boundingBox);
            }
          });
          if (has) {
            bb.getCenter(c);
            out.set(c.x, bb.min.y, bb.min.z + 0.04).add(node.position).add(root.position);
          }
        };
        computeTriggerUnderside(nodes["Trigger_LT"], thrusterOriginL);
        computeTriggerUnderside(nodes["Trigger_RT"], thrusterOriginR);
        hardwareVFX.setThrusterAnchors(thrusterOriginL, thrusterOriginR);

        const tmpBumpL = new THREE.Vector3(-0.48, 0.63, 0.14);
        const tmpBumpR = new THREE.Vector3(0.48, 0.63, 0.14);
        if (nodes["Bumper_LB"]) {
          tmpBumpL.copy(nodes["Bumper_LB"].position).add(root.position);
          tmpBumpL.x -= 0.22;
        }
        if (nodes["Bumper_RB"]) {
          tmpBumpR.copy(nodes["Bumper_RB"].position).add(root.position);
          tmpBumpR.x += 0.22;
        }
        hardwareVFX.setBumperAnchors(tmpBumpL, tmpBumpR);

        anchorGripL = root.getObjectByName("Anchor_Grip_L") ?? null;
        anchorGripR = root.getObjectByName("Anchor_Grip_R") ?? null;
        if (!anchorGripL) {
          fallbackGripL.set(-0.725, -0.335, -0.061).sub(center);
        }
        if (!anchorGripR) {
          fallbackGripR.set(0.725, -0.335, -0.061).sub(center);
        }

        // Attach ABXY optical rings & 0.1mm laser spikes directly to button centroids
        opticalVFX.attachToButtons([
          nodes["Button_A"],
          nodes["Button_B"],
          nodes["Button_X"],
          nodes["Button_Y"],
        ]);

        for (const n of NAMES) {
          const node = nodes[n];
          if (node) {
            rest[n] = { p: node.position.clone(), r: node.rotation.clone() };
            interactiveTargets.push(node);
          }
        }

        // Bind baked glTF Actions
        mixer = new THREE.AnimationMixer(root);
        const SCRUB_ACTIONS = new Set([
          "Explode_View",
          "LT_Pull",
          "RT_Pull",
          "LB_Press",
          "RB_Press",
          "Paddle_L_Press",
          "Paddle_R_Press",
        ]);
        for (const clip of gltf.animations) {
          const act = mixer.clipAction(clip);
          act.setLoop(THREE.LoopOnce, 1);
          if (SCRUB_ACTIONS.has(clip.name)) {
            act.clampWhenFinished = true;
            act.enabled = true;
            act.paused = true;
            act.play();
            act.time = 0;
          } else {
            act.clampWhenFinished = false;
            act.enabled = true;
            act.stop();
          }
          actions[clip.name] = act;
        }
        mixer.update(0);

        // Make Xbox guide emblem crisp luminous white across all sections
        nodes["Button_Xbox"]?.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          const cloned = mats.map((mt) => {
            if (mt.name === "Mat_Volt_Yellow") {
              const c = (mt as THREE.MeshStandardMaterial).clone();
              c.color.set("#f5f7f8");
              c.emissive.set("#ffffff");
              c.emissiveIntensity = 0.22;
              return c;
            }
            return mt;
          });
          m.material = Array.isArray(m.material) ? cloned : cloned[0];
        });

        // Clone Bumper_LB / Bumper_RB materials for Ice White (#E6F4FF) shoulder edge-trace flash
        for (const [bName, targetArr] of [
          ["Bumper_LB", bumperMatsL],
          ["Bumper_RB", bumperMatsR],
        ] as const) {
          nodes[bName]?.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            const cloned = mats.map((mt) => (mt as THREE.MeshStandardMaterial).clone());
            for (const c of cloned) {
              targetArr.push(c);
            }
            m.material = Array.isArray(m.material) ? cloned : cloned[0];
          });
        }

        // Give rear metal paddles distinct gunmetal metallic sheen so both paddles pop against Matte Obsidian shell
        for (const pName of ["Paddle_L", "Paddle_R"]) {
          nodes[pName]?.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            const cloned = mats.map((mt) => {
              const c = (mt as THREE.MeshStandardMaterial).clone();
              c.color.set("#454c54");
              c.metalness = 0.55;
              c.roughness = 0.36;
              return c;
            });
            m.material = Array.isArray(m.material) ? cloned : cloned[0];
          });
        }

        // Blend thumbstick rings & View/Menu glyphs to dark satin charcoal in Live Test (matching 04-live-test-mockup.png)
        const liveDimTargets: Record<string, string> = {
          LeftStick_Ring: "#1c2024",
          RightStick_Ring: "#1c2024",
          Button_View: "#5a626a",
          Button_Menu: "#5a626a",
        };
        for (const [n, hex] of Object.entries(liveDimTargets)) {
          nodes[n]?.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            const cloned = mats.map((mt) => {
              if (mt.name === "Mat_Volt_Yellow") {
                const c = (mt as THREE.MeshStandardMaterial).clone();
                faceMats.push({
                  mat: c,
                  base: c.color.clone(),
                  target: new THREE.Color(hex),
                });
                return c;
              }
              return mt;
            });
            m.material = Array.isArray(m.material) ? cloned : cloned[0];
          });
        }

        // clone volt-yellow glyph materials on face buttons so they can be recoloured + ignited
        for (const [name, info] of Object.entries(FACE_BUTTONS)) {
          nodes[name]?.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            const cloned = mats.map((mt) => {
              if (mt.name === "Mat_Volt_Yellow") {
                const c = (mt as THREE.MeshStandardMaterial).clone();
                faceMats.push({
                  mat: c,
                  base: c.color.clone(),
                  target: new THREE.Color(info.color),
                });
                abxyMats[info.index].push(c);
                return c;
              }
              return mt;
            });
            m.material = Array.isArray(m.material) ? cloned : cloned[0];
          });
        }

        // clone materials for hoverable internal parts
        for (const [group, list] of Object.entries(HIGHLIGHT_GROUPS)) {
          glowMats[group] = [];
          for (const n of list) {
            nodes[n]?.traverse((o) => {
              const m = o as THREE.Mesh;
              if (!m.isMesh) return;
              const mats = Array.isArray(m.material) ? m.material : [m.material];
              const cloned = mats.map((mt) => {
                const c = (mt as THREE.MeshStandardMaterial).clone();
                c.emissive = new THREE.Color("#c9f000");
                c.emissiveIntensity = 0;
                glowMats[group].push(c);
                return c;
              });
              m.material = Array.isArray(m.material) ? cloned : cloned[0];
            });
          }
        }

        // collect unique materials for smooth controller-only opacity fade in Reserve
        // + install surface-hugging grip haptic ripple on grip shell materials
        root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mt of mats) {
            if (mt && !seenMats.has(mt)) {
              seenMats.add(mt);
              if (mt.name === "Mat_Obsidian_Body" || mt.name === "Mat_Carbon_Grip") {
                installGripHapticRipple(mt as THREE.MeshStandardMaterial, hardwareVFX.hapticUniforms);
              }
              fadeMats.push({
                mat: mt,
                baseTransparent: mt.transparent,
                baseOpacity: mt.opacity,
                baseDepthWrite: mt.depthWrite,
              });
            }
          }
        });

        modelLoaded = true;
        bootStartAt = performance.now();
        store.bootScanAt = bootStartAt;
        holder.visible = true;
        onReady?.();
      },
      undefined,
      (err) => console.error("GLB load failed", err),
    );

    // ---- sizing -------------------------------------------------------------
    let W = 1;
    let H = 1;
    const resize = () => {
      W = host.clientWidth || 1;
      H = host.clientHeight || 1;
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
      camera.updateProjectionMatrix();
      canvasRect = renderer.domElement.getBoundingClientRect();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    // ---- helpers ------------------------------------------------------------
    const setRot = (n: string, x: number, y: number, z: number) => {
      const node = nodes[n];
      const r = rest[n];
      if (!node || !r) return;
      node.rotation.set(r.r.x + x, r.r.y + y, r.r.z + z);
    };
    const setPos = (n: string, x: number, y: number, z: number) => {
      const node = nodes[n];
      const r = rest[n];
      if (!node || !r) return;
      node.position.set(r.p.x + x, r.p.y + y, r.p.z + z);
    };

    const clock = new THREE.Clock();
    clock.start();
    const introStart = performance.now();
    let bootStartAt = introStart;
    let raf = 0;
    const smoothPtr = { x: 0, y: 0 };
    let yawSpring = 0;
    let pitchSpring = 0;
    let lastOpacity = "";
    let lastFadeO = -1;
    let isVisible = true;
    let isIntersecting = true;
    let physicsPosY = 0;
    let physicsPitch = 0;
    let physicsRoll = 0;
    let abxyTapImpulse = 0;
    let bumperTapImpulseL = 0;
    let bumperTapImpulseR = 0;
    let camDriftX = 0;
    let fovPunch = 0;
    let buttonShudderUntilMs = -1;
    let dampedS = store.s;
    let dampedExplode = 0;
    let inertiaPitch = 0;
    let inertiaY = 0;
    let inertiaRoll = 0;
    const identityQuat = new THREE.Quaternion();
    const DEG2RAD = Math.PI / 180;

    const initialPose = samplePose(store.s, store.narrow);
    const smoothPose = { ...initialPose };

    const loop = () => {
      if (disposed || !isVisible || !isIntersecting) {
        raf = 0;
        return;
      }
      raf = requestAnimationFrame(loop);
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;
      const k = 1 - Math.pow(0.0008, dt); // frame independent smoothing

      // Poll live gamepad/keyboard inside the single WebGL render loop
      if (store.live) {
        store.pollLiveInput?.();

        // Throttled 15Hz hover raycast over interactive meshes only
        if (pointerDirty && modelLoaded && interactiveTargets.length > 0) {
          const now = performance.now();
          if (now - lastRaycastAt >= 66) {
            lastRaycastAt = now;
            pointerDirty = false;
            pointerNdc.x = ((lastClientX - canvasRect.left) / (canvasRect.width || 1)) * 2 - 1;
            pointerNdc.y = -((lastClientY - canvasRect.top) / (canvasRect.height || 1)) * 2 + 1;
            raycaster.setFromCamera(pointerNdc, camera);
            const hits = raycaster.intersectObjects(interactiveTargets, true);
            let found: string | null = null;
            for (let i = 0; i < hits.length; i++) {
              const name = findInteractiveNode(hits[i].object);
              if (name) {
                found = name;
                break;
              }
            }
            if (store.hoveredNode !== found) {
              store.hoveredNode = found;
              document.body.style.cursor = found ? "pointer" : "";
            }
          }
        }
      }

      // Smoothly damped scroll progress (heavy follow-through) & velocity inertia
      dampedS = THREE.MathUtils.damp(dampedS, store.s, 5.8, dt);
      const s = dampedS;
      const targetPose = samplePose(s, store.narrow);

      scrollMotionRef.smoothedVelocity = THREE.MathUtils.damp(
        scrollMotionRef.smoothedVelocity,
        store.live ? 0 : scrollMotionRef.velocity,
        7.5,
        dt
      );
      const targetInertiaPitch = store.live ? 0 : clamp(scrollMotionRef.smoothedVelocity * -0.0042, -0.16, 0.16);
      const targetInertiaY = store.live ? 0 : clamp(scrollMotionRef.smoothedVelocity * 0.0028, -0.12, 0.12);
      const targetInertiaRoll = store.live ? 0 : clamp(scrollMotionRef.smoothedVelocity * 0.0014, -0.05, 0.05);
      inertiaPitch = THREE.MathUtils.damp(inertiaPitch, targetInertiaPitch, 10, dt);
      inertiaY = THREE.MathUtils.damp(inertiaY, targetInertiaY, 10, dt);
      inertiaRoll = THREE.MathUtils.damp(inertiaRoll, targetInertiaRoll, 10, dt);

      // 5-Step Guided Tour Pose Overrides in Live Input Mode
      let tourRx = targetPose.rx;
      let tourRy = targetPose.ry;
      if (store.live) {
        const step = store.liveTourStep;
        if (step === 0) {
          tourRx = 0.16;
          tourRy = -0.34;
        } else if (step === 1) {
          tourRx = 0.14;
          tourRy = 0.28;
        } else if (step === 2) {
          tourRx = 0.62;
          tourRy = -0.24;
        } else if (step === 3) {
          // 180-degree rear 3/4 view for CNC paddles & trigger locks
          tourRx = 0.18;
          tourRy = -2.75;
        } else {
          tourRx = 0.11;
          tourRy = -0.20;
        }
      }

      smoothPose.x = THREE.MathUtils.damp(smoothPose.x, targetPose.x, 8, dt);
      smoothPose.y = THREE.MathUtils.damp(smoothPose.y, targetPose.y, 8, dt);
      smoothPose.z = THREE.MathUtils.damp(smoothPose.z, targetPose.z, 6.2, dt);
      smoothPose.w = THREE.MathUtils.damp(smoothPose.w, targetPose.w, 8, dt);
      smoothPose.rx = THREE.MathUtils.damp(smoothPose.rx, tourRx, 8, dt);
      smoothPose.ry = THREE.MathUtils.damp(smoothPose.ry, tourRy, 8, dt);
      smoothPose.rz = THREE.MathUtils.damp(smoothPose.rz, targetPose.rz, 8, dt);
      smoothPose.ex = THREE.MathUtils.damp(smoothPose.ex, targetPose.ex, 8, dt);
      smoothPose.o = THREE.MathUtils.damp(smoothPose.o, targetPose.o, 18, dt);
      if (targetPose.o === 0 && smoothPose.o < 0.025) smoothPose.o = 0;
      const pose = smoothPose;

      const hh = 2 * DIST * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
      const ww = hh * (W / H);
      const unit = Math.min(hh, ww * 0.56);

      // PlayStation-style boot sequence & dynamic camera FOV rig
      const nowMs = performance.now();
      const bootSec = Math.max(0, (nowMs - bootStartAt) / 1000);
      const intro = smooth(0, 1, clamp(bootSec / 1.9));
      const scale = ((pose.w * unit) / 2.0) * (0.92 + 0.08 * intro);

      let targetFov = FOV;
      if (store.live) {
        const step = store.liveTourStep;
        if (step === 0) targetFov = 22.0;
        else if (step === 1) targetFov = 21.5;
        else if (step === 2) targetFov = 21.0;
        else if (step === 3) targetFov = 23.5;
        else targetFov = 26.0;
        targetFov += fovPunch;
      } else if (bootSec < 2.1) {
        targetFov = lerp(19.5, FOV, smooth(0.15, 1.0, bootSec / 1.85));
      }
      const nextFov = THREE.MathUtils.damp(camera.fov, targetFov, 6, dt);
      if (Math.abs(nextFov - camera.fov) > 0.01) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }

      // Sweeping studio specular light (on boot or Live Mode launch)
      const sweepRef = store.bootScanAt >= 0 ? store.bootScanAt : bootStartAt;
      const sweepP = (nowMs - sweepRef) / 1200;
      if (sweepP >= 0 && sweepP <= 1) {
        sweepLight.position.set(-4.5 + sweepP * 9.0, 2.2, 3.8);
        sweepLight.intensity = Math.sin(sweepP * Math.PI) * 2.6;
      } else {
        sweepLight.intensity = 0;
      }

      // pointer parallax + drag spring
      smoothPtr.x = lerp(smoothPtr.x, store.pointer.x, k * 0.6);
      smoothPtr.y = lerp(smoothPtr.y, store.pointer.y, k * 0.6);
      if (store.drag.active) {
        yawSpring = store.drag.yaw;
        pitchSpring = store.drag.pitch;
      } else {
        store.drag.yaw = lerp(store.drag.yaw, 0, 1 - Math.pow(0.02, dt));
        store.drag.pitch = lerp(store.drag.pitch, 0, 1 - Math.pow(0.02, dt));
        yawSpring = store.drag.yaw;
        pitchSpring = store.drag.pitch;
      }

      let spin = 0;
      if (store.spinAt >= 0) {
        const p = clamp((performance.now() - store.spinAt) / 2400);
        spin = smooth(0, 1, p) * Math.PI * 2;
        if (p >= 1) store.spinAt = -1;
      }

      // scene weights for local behaviours
      const w2 = clamp(1 - Math.abs(s - 2) * 2);

      const float = Math.sin(t * 1.15) * 0.012 * hh;
      holder.position.set(
        pose.x * ww,
        pose.y * hh + float + (1 - intro) * -0.03 * hh + inertiaY,
        pose.z,
      );
      // Physical mass, stick banking (additive ±0.06 rad) + scroll-velocity inertia
      const axNow = applied.axes;
      const stickBankPitch = (axNow[1] + axNow[3]) * 0.05;
      const stickBankRoll = -(axNow[0] + axNow[2]) * 0.06;

      holder.scale.setScalar(Math.max(0.0001, scale));
      holder.rotation.set(
        pose.rx + smoothPtr.y * 0.12 + pitchSpring + Math.sin(t * 0.9) * 0.018 + stickBankPitch + inertiaPitch,
        pose.ry + smoothPtr.x * 0.19 + yawSpring + spin + Math.sin(t * 0.7) * 0.03 + (1 - intro) * 0.5,
        pose.rz + Math.sin(t * 0.6) * 0.012 + stickBankRoll + inertiaRoll,
        "XYZ",
      );
      const introStr = intro.toFixed(3);
      if (introStr !== lastOpacity) {
        lastOpacity = introStr;
        renderer.domElement.style.opacity = introStr;
      }

      // Fade controller cleanly out independently of atmospheric clouds
      const ctrlVisible = modelLoaded && pose.o > 0.005;
      holder.visible = ctrlVisible;
      if (ctrlVisible) {
        const isOpaque = pose.o >= 0.995;
        const targetFadeO = isOpaque ? 1 : pose.o;
        if (Math.abs(targetFadeO - lastFadeO) > 0.002) {
          lastFadeO = targetFadeO;
          for (let i = 0; i < fadeMats.length; i++) {
            const fm = fadeMats[i];
            if (isOpaque) {
              fm.mat.transparent = fm.baseTransparent;
              fm.mat.opacity = fm.baseOpacity;
              fm.mat.depthWrite = fm.baseDepthWrite;
            } else {
              fm.mat.transparent = true;
              fm.mat.opacity = fm.baseOpacity * pose.o;
              fm.mat.depthWrite = pose.o > 0.5 ? fm.baseDepthWrite : false;
            }
          }
        }
      }

      // Update 3D atmospheric depth planes, foreground mist & camera parallax
      atmosphere.update(dt, t, s, smoothPtr.x, smoothPtr.y, camera);
      if (store.live) {
        camera.position.x += camDriftX;
        camera.lookAt(0, 0, 0);
      }

      // explode + magnetic boot assembly snap + weighted mechanical Explode_View damping
      const bootEx = bootSec < 1.3 ? (1 - smooth(0.1, 1.0, bootSec / 1.15)) * 0.22 : 0;
      const ex = pose.ex + bootEx;
      dampedExplode = THREE.MathUtils.damp(dampedExplode, ex, 5.8, dt);
      pcbFill.intensity = dampedExplode * 1.35;
      rearRim.intensity = w2 * 0.95;

      const explodeAct = actions["Explode_View"];
      if (explodeAct) {
        explodeAct.time = clamp(dampedExplode, 0, 1) * 0.72 * explodeAct.getClip().duration;
      }

      // Keep ABXY consistent with Matte Obsidian + Volt Yellow palette
      for (let i = 0; i < faceMats.length; i++) {
        faceMats[i].mat.color.copy(faceMats[i].base);
      }

      // glow highlights (Zero Drift specs)
      for (let i = 0; i < HIGHLIGHT_KEYS.length; i++) {
        const g = HIGHLIGHT_KEYS[i];
        const want = store.highlight === g ? 1 : 0;
        glowValue[g] = THREE.MathUtils.damp(glowValue[g], want, 10, dt);
        const list = glowMats[g];
        if (list) {
          for (let j = 0; j < list.length; j++) {
            list[j].emissiveIntensity = glowValue[g] * 1.1;
          }
        }
      }

      // ---- input mirroring + boot calibration flick --------------------------
      const live = store.live;
      liveMix = THREE.MathUtils.damp(liveMix, live ? 1 : 0, 7, dt);

      // Carve Obsidian silhouette out of radial studio depth (#1B2028 -> #0E1116 -> #07090C) + cool-slate rim
      renderer.setClearColor(0x07090c, liveMix);
      if (liveMix > 0.005) {
        const a = liveMix.toFixed(3);
        host.style.background = `radial-gradient(ellipse at 54% 48%, rgba(27, 32, 40, ${a}) 0%, rgba(14, 17, 22, ${a}) 48%, rgba(7, 9, 12, ${a}) 100%)`;
      } else if (host.style.background) {
        host.style.background = "";
      }
      rim.intensity = lerp(2.2, 3.2, liveMix);
      coolSlateRim.intensity = lerp(0, 2.8, liveMix);
      scene.environmentIntensity = lerp(0.72, 0.95, liveMix);
      if (live !== prevLive) {
        scene.environment = live ? darkStudioEnvTex : envTex;
        prevLive = live;
      }

      const demoV = (0.5 + 0.5 * Math.sin(t * 2.1)) * (store.mode === "short" ? 0.22 : 1) * w2;
      const calibActive = !live && bootSec >= 1.1 && bootSec <= 1.85;
      const calibWave = calibActive ? Math.sin(((bootSec - 1.1) / 0.75) * Math.PI * 2) * 0.55 : 0;
      const calibTrig = calibActive ? Math.sin(((bootSec - 1.1) / 0.75) * Math.PI) * 0.45 : 0;

      const inAxes = live ? store.input.axes : ZERO_AXES;
      const inBtn = live ? store.input.buttons : ZERO_BUTTONS;

      for (let i = 0; i < 4; i++) {
        const targetAx = live ? (inAxes[i] ?? 0) : (i === 0 || i === 2 ? calibWave : 0);
        applied.axes[i] = lerp(applied.axes[i], targetAx, k);
      }

      const triggerCap = live && store.hairTrigger ? 0.36 : 1.0;
      for (let i = 0; i < 19; i++) {
        const rawBtn = inBtn[i] ?? 0;
        const target = i === 6 || i === 7 ? Math.min(triggerCap, Math.max(rawBtn, demoV, calibTrig)) : rawBtn;
        applied.buttons[i] = lerp(applied.buttons[i], target, Math.min(1, k * 1.4));

        // Edge-triggered audio + physical ERM bursts + separated LB/RB vs LT/RT/Paddles VFX
        if (live && i !== 6 && i !== 7) {
          const isPressed = rawBtn >= 0.5;
          const wasPressed = prevButtons[i] >= 0.5;
          if (isPressed && !wasPressed) {
            buttonShudderUntilMs = nowMs + 55;
            if (i <= 3) {
              soundEngine.playFaceSwitch(i);
              opticalVFX.triggerButton(i);
              abxyTapImpulse = 1.0;
              triggerButtonRumble("face");
              store.onInputActivity?.("face");
            } else if (i >= 12 && i <= 15) {
              soundEngine.playSwitchClick(1.04);
              triggerButtonRumble("face");
            } else if (i === 4) {
              // LB Digital Optical Bumper: Ice White (#E6F4FF) shoulder trace, ZERO lower-grip glow
              soundEngine.playBumperClick();
              triggerButtonRumble("bumper");
              hardwareVFX.triggerBumperFlash("L");
              bumperTapImpulseL = 1.0;
            } else if (i === 5) {
              // RB Digital Optical Bumper: Ice White (#E6F4FF) shoulder trace, ZERO lower-grip glow
              soundEngine.playBumperClick();
              triggerButtonRumble("bumper");
              hardwareVFX.triggerBumperFlash("R");
              bumperTapImpulseR = 1.0;
            } else if (i === 17) {
              soundEngine.playSwitchClick(1.18);
              triggerButtonRumble("bumper");
              hardwareVFX.triggerGripWave("L");
              store.onInputActivity?.("paddle");
            } else if (i === 18) {
              soundEngine.playSwitchClick(1.18);
              triggerButtonRumble("bumper");
              hardwareVFX.triggerGripWave("R");
              store.onInputActivity?.("paddle");
            } else {
              soundEngine.playSwitchClick(0.95);
              triggerButtonRumble("system");
            }
          }
          prevButtons[i] = rawBtn;
        } else if (!live) {
          prevButtons[i] = 0;
        }
      }

      const b = applied.buttons;
      const ax = applied.axes;

      if (live && (Math.hypot(ax[0], ax[1]) > 0.35 || Math.hypot(ax[2], ax[3]) > 0.35)) {
        store.onInputActivity?.("stick");
      }

      // Trigger stop / bottom-out click + isolated per-side grip haptic ripple
      if (live) {
        const stopThreshold = store.hairTrigger ? 0.36 : 0.95;
        const ltBottom = (inBtn[6] ?? 0) >= stopThreshold;
        const rtBottom = (inBtn[7] ?? 0) >= stopThreshold;
        if (ltBottom && !prevLTBottom) {
          soundEngine.playTriggerStop(store.hairTrigger);
          triggerButtonRumble("triggerStop");
          hardwareVFX.triggerGripWave("L");
          store.onInputActivity?.("trigger");
        }
        if (rtBottom && !prevRTBottom) {
          soundEngine.playTriggerStop(store.hairTrigger);
          triggerButtonRumble("triggerStop");
          hardwareVFX.triggerGripWave("R");
          store.onInputActivity?.("trigger");
        }
        prevLTBottom = ltBottom;
        prevRTBottom = rtBottom;

        if (store.hapticPulseAt >= 0 && store.hapticPulseAt !== lastHapticAt) {
          lastHapticAt = store.hapticPulseAt;
          hardwareVFX.triggerGripWave("both");
        }
        if (store.bootScanAt >= 0 && store.bootScanAt !== lastBootScanAt) {
          lastBootScanAt = store.bootScanAt;
        }
      } else {
        prevLTBottom = false;
        prevRTBottom = false;
      }

      // Scrub verified Blender glTF Actions directly (zero React setState)
      const ltTarget = Math.min(triggerCap, Math.max(inBtn[6] ?? 0, demoV, calibTrig));
      const rtTarget = Math.min(triggerCap, Math.max(inBtn[7] ?? 0, demoV, calibTrig));
      applied.ltPull = THREE.MathUtils.damp(applied.ltPull, ltTarget, 24, dt);
      applied.rtPull = THREE.MathUtils.damp(applied.rtPull, rtTarget, 24, dt);
      applied.lbPress = THREE.MathUtils.damp(applied.lbPress, inBtn[4] ?? 0, 28, dt);
      applied.rbPress = THREE.MathUtils.damp(applied.rbPress, inBtn[5] ?? 0, 28, dt);
      applied.paddleL = THREE.MathUtils.damp(applied.paddleL, inBtn[17] ?? 0, 28, dt);
      applied.paddleR = THREE.MathUtils.damp(applied.paddleR, inBtn[18] ?? 0, 28, dt);

      if (actions["LT_Pull"]) actions["LT_Pull"].time = applied.ltPull * actions["LT_Pull"].getClip().duration;
      if (actions["RT_Pull"]) actions["RT_Pull"].time = applied.rtPull * actions["RT_Pull"].getClip().duration;
      if (actions["LB_Press"]) actions["LB_Press"].time = applied.lbPress * actions["LB_Press"].getClip().duration;
      if (actions["RB_Press"]) actions["RB_Press"].time = applied.rbPress * actions["RB_Press"].getClip().duration;
      if (actions["Paddle_L_Press"]) actions["Paddle_L_Press"].time = applied.paddleL * actions["Paddle_L_Press"].getClip().duration;
      if (actions["Paddle_R_Press"]) actions["Paddle_R_Press"].time = applied.paddleR * actions["Paddle_R_Press"].getClip().duration;

      mixer?.update(dt);

      // Gyro base orientation (WebHID hardware or Virtual 6-Axis IMU fallback)
      const gyroActive = live && store.gyroEnabled;
      if (gyroActive && gyroStateRef.current.mode === "virtual") {
        updateVirtualGyro(
          dt,
          inAxes[0] ?? 0,
          inAxes[1] ?? 0,
          inAxes[2] ?? 0,
          pitchSpring,
          yawSpring
        );
      }
      const slerpAlpha = 1 - Math.exp(-12 * dt);
      gyroBaseGroup.quaternion.slerp(
        gyroActive ? gyroStateRef.current.quaternion : identityQuat,
        slerpAlpha
      );
      gyroGimbalVFX.update(
        dt,
        gyroActive,
        gyroStateRef.current.pitchDeg * DEG2RAD,
        gyroStateRef.current.rollDeg * DEG2RAD,
        gyroStateRef.current.yawDeg * DEG2RAD
      );

      // Equal-and-opposite thruster lift, roll, localized grip shudder + ABXY thumb tap + LB/RB downward shoulder tap
      const ltThrust = live ? (store.hairTrigger ? Math.min(1, applied.ltPull / 0.36) : applied.ltPull) : 0;
      const rtThrust = live ? (store.hairTrigger ? Math.min(1, applied.rtPull / 0.36) : applied.rtPull) : 0;
      const targetLiftY = live ? 0.11 * (ltThrust + rtThrust) : 0;
      const targetRoll = live ? 0.20 * (rtThrust - ltThrust) : 0;
      const targetPitchKick = live ? 0.07 * Math.max(ltThrust, rtThrust) : 0;

      // Living-lens camera micro-response (Live Input Mode only)
      camDriftX = THREE.MathUtils.damp(camDriftX, live ? (rtThrust - ltThrust) * 0.07 : 0, 8, dt);
      fovPunch = THREE.MathUtils.damp(fovPunch, live ? Math.min(ltThrust, rtThrust) * 0.7 : 0, 8, dt);

      physicsPosY = THREE.MathUtils.damp(physicsPosY, targetLiftY, 16, dt);
      physicsRoll = THREE.MathUtils.damp(physicsRoll, targetRoll, 16, dt);
      physicsPitch = THREE.MathUtils.damp(physicsPitch, targetPitchKick, 16, dt);
      abxyTapImpulse = live ? THREE.MathUtils.damp(abxyTapImpulse, 0, 22, dt) : 0;
      bumperTapImpulseL = live ? THREE.MathUtils.damp(bumperTapImpulseL, 0, 24, dt) : 0;
      bumperTapImpulseR = live ? THREE.MathUtils.damp(bumperTapImpulseR, 0, 24, dt) : 0;

      const hapticBurstActive =
        live && store.hapticPulseAt >= 0 && nowMs - store.hapticPulseAt < 220;
      const buttonBurstActive = live && nowMs < buttonShudderUntilMs;
      const shudderActive = live && (ltThrust > 0.15 || rtThrust > 0.15 || hapticBurstActive || buttonBurstActive);
      const shudderInt = shudderActive
        ? Math.max(ltThrust, rtThrust, hapticBurstActive ? 0.85 : 0, buttonBurstActive ? 0.75 : 0)
        : 0;
      const shudderY = shudderActive ? Math.sin(t * 72) * 0.006 * shudderInt : 0;
      const shudderRoll = shudderActive ? Math.sin(t * 78) * 0.008 * shudderInt : 0;

      physicsGroup.position.set(
        0,
        physicsPosY + shudderY - 0.014 * abxyTapImpulse - 0.015 * (bumperTapImpulseL + bumperTapImpulseR),
        -0.008 * abxyTapImpulse
      );
      physicsGroup.rotation.set(
        physicsPitch + 0.022 * abxyTapImpulse,
        0,
        physicsRoll + shudderRoll - 0.012 * abxyTapImpulse + 0.035 * (bumperTapImpulseL - bumperTapImpulseR)
      );

      // Pressurized analog thruster audio + proportional continuous physical trigger rumble
      soundEngine.updateThruster(live ? Math.max(ltThrust, rtThrust) : 0);
      updateContinuousTriggerRumble(live ? ltThrust : 0, live ? rtThrust : 0);

      // Update world-space grip anchor uniforms for surface-hugging haptic ripple
      if (live) {
        hardwareVFX.hapticUniforms.uCtrlScale.value = Math.max(0.0001, scale);
        if (anchorGripL) {
          anchorGripL.getWorldPosition(hardwareVFX.hapticUniforms.uAnchorGripL.value);
        } else {
          scratchAnchorL.copy(fallbackGripL);
          physicsGroup.localToWorld(scratchAnchorL);
          hardwareVFX.hapticUniforms.uAnchorGripL.value.copy(scratchAnchorL);
        }
        if (anchorGripR) {
          anchorGripR.getWorldPosition(hardwareVFX.hapticUniforms.uAnchorGripR.value);
        } else {
          scratchAnchorR.copy(fallbackGripR);
          physicsGroup.localToWorld(scratchAnchorR);
          hardwareVFX.hapticUniforms.uAnchorGripR.value.copy(scratchAnchorR);
        }
      }

      setRot("LeftStick", ax[1] * 0.38, ax[0] * 0.38, 0);
      setPos("LeftStick", ax[0] * 0.035, -ax[1] * 0.035, -b[10] * 0.04);
      setRot("RightStick", ax[3] * 0.38, ax[2] * 0.38, 0);
      setPos("RightStick", ax[2] * 0.035, -ax[3] * 0.035, -b[11] * 0.04);

      setPos("Button_A", 0, 0, -b[0] * 0.04);
      setPos("Button_B", 0, 0, -b[1] * 0.04);
      setPos("Button_X", 0, 0, -b[2] * 0.04);
      setPos("Button_Y", 0, 0, -b[3] * 0.04);
      setPos("Button_View", 0, 0, -b[8] * 0.03);
      setPos("Button_Menu", 0, 0, -b[9] * 0.03);

      setRot("DPad", -(b[12] - b[13]) * 0.2, (b[15] - b[14]) * 0.2, 0);

      // trigger lock sliders
      const wantLock = store.live ? (store.hairTrigger ? 1 : 0) : (store.mode === "short" ? 1 : 0);
      applied.lock = lerp(applied.lock, wantLock, k);
      setPos("TriggerLock_L", 0, applied.lock * -0.07, 0);
      setPos("TriggerLock_R", 0, applied.lock * -0.07, 0);

      hardwareVFX.update(dt, t, ltThrust, rtThrust, live);
      opticalVFX.update(dt, live);

      // Ice White (#E6F4FF) bumper specular edge-trace flash strictly on pressed LB / RB
      const bFlashL = hardwareVFX.getBumperFlash("L");
      const bFlashR = hardwareVFX.getBumperFlash("R");
      for (let j = 0; j < bumperMatsL.length; j++) {
        bumperMatsL[j].emissive.setHex(0xe6f4ff);
        bumperMatsL[j].emissiveIntensity = bFlashL * 2.2;
      }
      for (let j = 0; j < bumperMatsR.length; j++) {
        bumperMatsR[j].emissive.setHex(0xe6f4ff);
        bumperMatsR[j].emissiveIntensity = bFlashR * 2.2;
      }

      // Matte-Obsidian studio floor reflection & real-time Volt Yellow thruster spill
      if (liveMix > 0.005) {
        scratchPoolL.copy(thrusterOriginL);
        physicsGroup.localToWorld(scratchPoolL);
        scratchPoolR.copy(thrusterOriginR);
        physicsGroup.localToWorld(scratchPoolR);
        studioFloorVFX.update(
          liveMix,
          ltThrust,
          rtThrust,
          bFlashL,
          bFlashR,
          scratchPoolL.x,
          scratchPoolL.z,
          scratchPoolR.x,
          scratchPoolR.z
        );
      } else {
        studioFloorVFX.update(0, 0, 0, 0, 0, -0.48, -0.1, 0.48, -0.1);
      }

      // ABXY glyph emissive ignition (140ms fast exponential decay)
      for (let i = 0; i < 4; i++) {
        const boost = opticalVFX.getEmissiveBoost(i);
        const list = abxyMats[i];
        for (let j = 0; j < list.length; j++) {
          list[j].emissive.copy(list[j].color);
          list[j].emissiveIntensity = boost;
        }
      }

      renderer.render(scene, camera);
    };
    const syncRaf = () => {
      if (disposed) return;
      if (isVisible && isIntersecting && raf === 0) {
        clock.getDelta();
        raf = requestAnimationFrame(loop);
      } else if ((!isVisible || !isIntersecting) && raf !== 0) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    const onVisibility = () => {
      isVisible = !document.hidden;
      syncRaf();
    };
    document.addEventListener("visibilitychange", onVisibility);

    const io = new IntersectionObserver(
      (entries) => {
        isIntersecting = entries[0]?.isIntersecting ?? true;
        syncRaf();
      },
      { threshold: 0.01 }
    );
    io.observe(host);

    raf = requestAnimationFrame(loop);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVisibility);
      io.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      document.body.style.cursor = "";
      ro.disconnect();
      atmosphere.dispose();
      hardwareVFX.dispose();
      opticalVFX.dispose();
      gyroGimbalVFX.dispose();
      studioFloorVFX.dispose();
      soundEngine.updateThruster(0);
      updateContinuousTriggerRumble(0, 0);
      envTex.dispose();
      darkStudioEnvTex.dispose();
      pmrem.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry?.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mt) => {
            Object.values(mt).forEach((v) => {
              if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose();
            });
            mt.dispose();
          });
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={hostRef} className="absolute inset-0 z-20 pointer-events-none" aria-hidden />;
}
