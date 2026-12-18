import * as THREE from "three";

export type GyroMode = "off" | "webhid" | "virtual";

export type GyroState = {
  connected: boolean;
  deviceName: string;
  mode: GyroMode;
  quaternion: THREE.Quaternion;
  pitchDeg: number;
  rollDeg: number;
  yawDeg: number;
};

export const gyroStateRef: { current: GyroState } = {
  current: {
    connected: false,
    deviceName: "",
    mode: "off",
    quaternion: new THREE.Quaternion(),
    pitchDeg: 0,
    rollDeg: 0,
    yawDeg: 0,
  },
};

type HidDeviceLike = {
  vendorId: number;
  productId: number;
  productName?: string;
  opened: boolean;
  open: () => Promise<void>;
  close: () => Promise<void>;
  sendReport: (reportId: number, data: BufferSource) => Promise<void>;
  addEventListener: (type: string, listener: (ev: unknown) => void) => void;
  removeEventListener: (type: string, listener: (ev: unknown) => void) => void;
};

type HidInputEvent = {
  reportId: number;
  data: DataView;
};

type NavigatorWithHid = Navigator & {
  hid?: {
    requestDevice: (opts: { filters: { vendorId: number; productId: number }[] }) => Promise<HidDeviceLike[]>;
    addEventListener: (type: string, listener: (ev: { device: HidDeviceLike }) => void) => void;
    removeEventListener: (type: string, listener: (ev: { device: HidDeviceLike }) => void) => void;
  };
};

const HID_FILTERS = [
  { vendorId: 0x054c, productId: 0x0ce6 }, // DualSense
  { vendorId: 0x054c, productId: 0x0df2 }, // DualSense Edge
  { vendorId: 0x054c, productId: 0x05c4 }, // DualShock 4 v1
  { vendorId: 0x054c, productId: 0x09cc }, // DualShock 4 v2
  { vendorId: 0x057e, productId: 0x2009 }, // Nintendo Switch Pro
];

// Hoisted scratch math objects — ZERO allocations in inputreport or 60fps loop
const rawQuat = new THREE.Quaternion();
const zeroOffsetQuat = new THREE.Quaternion();
const deltaQuat = new THREE.Quaternion();
const deltaEuler = new THREE.Euler(0, 0, 0, "YXZ");
const outEuler = new THREE.Euler(0, 0, 0, "YXZ");

let activeDevice: HidDeviceLike | null = null;
let lastReportAt = 0;
let filtPitch = 0;
let filtRoll = 0;
let filtYaw = 0;
let virtPitch = 0;
let virtRoll = 0;
let virtYaw = 0;

const statusListeners = new Set<() => void>();
export function subscribeGyroStatus(fn: () => void): () => void {
  statusListeners.add(fn);
  return () => statusListeners.delete(fn);
}
function notifyStatus(): void {
  statusListeners.forEach((fn) => fn());
}

export function isWebHidSupported(): boolean {
  return typeof navigator !== "undefined" && "hid" in navigator;
}

export function setGyroEnabled(enabled: boolean): void {
  const st = gyroStateRef.current;
  if (!enabled) {
    st.mode = "off";
    st.quaternion.identity();
    st.pitchDeg = 0;
    st.rollDeg = 0;
    st.yawDeg = 0;
    virtPitch = 0;
    virtRoll = 0;
    virtYaw = 0;
  } else {
    st.mode = st.connected ? "webhid" : "virtual";
  }
  notifyStatus();
}

export function recenterGyro(): void {
  if (gyroStateRef.current.mode === "webhid") {
    zeroOffsetQuat.copy(rawQuat).invert();
    gyroStateRef.current.quaternion.identity();
  } else {
    virtPitch = 0;
    virtRoll = 0;
    virtYaw = 0;
    gyroStateRef.current.quaternion.identity();
  }
  gyroStateRef.current.pitchDeg = 0;
  gyroStateRef.current.rollDeg = 0;
  gyroStateRef.current.yawDeg = 0;
}

function updateTelemetryFromQuat(q: THREE.Quaternion): void {
  outEuler.setFromQuaternion(q, "YXZ");
  const RAD2DEG = 180 / Math.PI;
  gyroStateRef.current.pitchDeg = outEuler.x * RAD2DEG;
  gyroStateRef.current.yawDeg = outEuler.y * RAD2DEG;
  gyroStateRef.current.rollDeg = outEuler.z * RAD2DEG;
}

function handleHidInputReport(ev: unknown): void {
  const { reportId, data } = ev as HidInputEvent;
  if (!activeDevice || !data || data.byteLength < 25) return;

  const now = performance.now();
  const dt = lastReportAt > 0 ? Math.min(0.05, (now - lastReportAt) / 1000) : 0.004;
  lastReportAt = now;

  let gx = 0;
  let gy = 0;
  let gz = 0;
  let ax = 0;
  let ay = 0;
  let az = 0;
  let gyroScale = 0.001065; // ~2000 dps -> rad/s

  if (activeDevice.vendorId === 0x054c) {
    const isDualSense = activeDevice.productId === 0x0ce6 || activeDevice.productId === 0x0df2;
    let base = -1;
    if (isDualSense) {
      if (reportId === 0x01 && data.byteLength >= 27) base = 15;
      else if (reportId === 0x31 && data.byteLength >= 28) base = 16;
    } else {
      if (reportId === 0x01 && data.byteLength >= 25) base = 13;
      else if (reportId === 0x11 && data.byteLength >= 27) base = 15;
    }
    if (base < 0) return;

    gx = data.getInt16(base, true);
    gy = data.getInt16(base + 2, true);
    gz = data.getInt16(base + 4, true);
    ax = data.getInt16(base + 6, true);
    ay = data.getInt16(base + 8, true);
    az = data.getInt16(base + 10, true);
  } else if (activeDevice.vendorId === 0x057e) {
    if (reportId !== 0x30 || data.byteLength < 25) return;
    ax = data.getInt16(13, true);
    ay = data.getInt16(15, true);
    az = data.getInt16(17, true);
    gx = data.getInt16(19, true);
    gy = data.getInt16(21, true);
    gz = data.getInt16(23, true);
    gyroScale = 0.00122;
  } else {
    return;
  }

  // Complementary filter: high-pass integrated gyro + low-pass gravity tilt correction
  const rx = gx * gyroScale;
  const ry = gy * gyroScale;
  const rz = gz * gyroScale;

  filtPitch += rx * dt;
  filtYaw += ry * dt;
  filtRoll += rz * dt;

  const accMag = Math.hypot(ax, ay, az);
  if (accMag > 1000) {
    const accPitch = Math.atan2(az, Math.hypot(ax, ay));
    const accRoll = Math.atan2(-ax, Math.hypot(ay, az));
    const alpha = 0.98;
    filtPitch = alpha * filtPitch + (1 - alpha) * accPitch;
    filtRoll = alpha * filtRoll + (1 - alpha) * accRoll;
  }

  deltaEuler.set(filtPitch, filtYaw, filtRoll, "YXZ");
  rawQuat.setFromEuler(deltaEuler);

  if (gyroStateRef.current.mode === "webhid") {
    deltaQuat.multiplyQuaternions(zeroOffsetQuat, rawQuat);
    gyroStateRef.current.quaternion.copy(deltaQuat);
    updateTelemetryFromQuat(deltaQuat);
  }
}

export async function pairWebHidGyro(): Promise<boolean> {
  const nav = navigator as NavigatorWithHid;
  if (!nav.hid) return false;

  try {
    const devices = await nav.hid.requestDevice({ filters: HID_FILTERS });
    const dev = devices[0];
    if (!dev) return false;

    if (activeDevice && activeDevice !== dev) {
      await disconnectWebHidGyro();
    }

    if (!dev.opened) {
      await dev.open();
    }

    // Enable IMU on Nintendo Switch Pro Controller via 0x40 subcommand
    if (dev.vendorId === 0x057e && dev.productId === 0x2009) {
      const enableImu = new Uint8Array([0x01, 0, 0, 0, 0, 0, 0, 0, 0, 0x40, 0x01]);
      await dev.sendReport(0x01, enableImu).catch(() => {});
    }

    activeDevice = dev;
    lastReportAt = 0;
    filtPitch = 0;
    filtRoll = 0;
    filtYaw = 0;
    zeroOffsetQuat.identity();
    rawQuat.identity();

    dev.addEventListener("inputreport", handleHidInputReport);
    nav.hid.addEventListener("disconnect", onHidDisconnect);

    gyroStateRef.current.connected = true;
    gyroStateRef.current.deviceName = dev.productName?.trim() || "6-Axis Controller";
    if (gyroStateRef.current.mode !== "off") {
      gyroStateRef.current.mode = "webhid";
    }
    notifyStatus();
    return true;
  } catch {
    return false;
  }
}

function onHidDisconnect(ev: { device: HidDeviceLike }): void {
  if (ev.device === activeDevice) {
    void disconnectWebHidGyro();
  }
}

export async function disconnectWebHidGyro(): Promise<void> {
  const nav = navigator as NavigatorWithHid;
  if (activeDevice) {
    activeDevice.removeEventListener("inputreport", handleHidInputReport);
    await activeDevice.close().catch(() => {});
    activeDevice = null;
  }
  nav.hid?.removeEventListener("disconnect", onHidDisconnect);

  gyroStateRef.current.connected = false;
  gyroStateRef.current.deviceName = "";
  if (gyroStateRef.current.mode === "webhid") {
    gyroStateRef.current.mode = "virtual";
  }
  notifyStatus();
}

/**
 * Updates Virtual 6-Axis IMU orientation when Gyro Mode is ON without WebHID hardware.
 * Driven by LeftStick (Pitch & Roll) + RightStick X (Yaw) + optional 3D drag tilt.
 */
export function updateVirtualGyro(
  dt: number,
  leftX: number,
  leftY: number,
  rightX: number,
  dragPitch: number,
  dragYaw: number
): void {
  const st = gyroStateRef.current;
  if (st.mode !== "virtual") return;

  const targetPitch = Math.max(-0.78, Math.min(0.78, -leftY * 0.52 + dragPitch * 0.7));
  const targetRoll = Math.max(-0.78, Math.min(0.78, -leftX * 0.58));
  const targetYaw = Math.max(-0.95, Math.min(0.95, -rightX * 0.65 + dragYaw * 0.7));

  virtPitch = THREE.MathUtils.damp(virtPitch, targetPitch, 9, dt);
  virtRoll = THREE.MathUtils.damp(virtRoll, targetRoll, 9, dt);
  virtYaw = THREE.MathUtils.damp(virtYaw, targetYaw, 9, dt);

  deltaEuler.set(virtPitch, virtYaw, virtRoll, "YXZ");
  st.quaternion.setFromEuler(deltaEuler);
  updateTelemetryFromQuat(st.quaternion);
}
