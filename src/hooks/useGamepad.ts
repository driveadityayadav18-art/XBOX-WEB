import { useEffect, useState } from "react";
import { store } from "../lib/store";
import { soundEngine } from "../lib/soundEngine";

export type GamepadConnectionStatus = {
  connected: boolean;
  label: string;
};

const DEADZONE = 0.06;
const PREVENT_KEYS = new Set([
  "Space",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);

// Button indices:
// 0: A, 1: B, 2: X, 3: Y, 4: LB, 5: RB, 6: LT, 7: RT,
// 8: View, 9: Menu, 10: L3, 11: R3, 12: DPadUp, 13: DPadDown, 14: DPadLeft, 15: DPadRight, 16: Xbox
// Extra virtual indices for rear paddles: 17: Paddle_L, 18: Paddle_R
const KEYMAP: Record<string, number> = {
  Space: 0,
  Enter: 1,
  KeyZ: 2,
  KeyX: 3,
  KeyQ: 4,
  KeyE: 5,
  Digit1: 6,
  ShiftLeft: 6,
  Digit2: 7,
  ControlLeft: 7,
  KeyN: 8,
  KeyM: 9,
  KeyT: 12,
  KeyG: 13,
  KeyV: 14,
  KeyH: 15,
  KeyL: 16,
  KeyR: 17,
  KeyF: 18,
};

function applyRadialDeadzone(x: number, y: number): [number, number] {
  const mag = Math.hypot(x, y);
  if (mag < DEADZONE) return [0, 0];
  const scaled = Math.min(1, (mag - DEADZONE) / (1 - DEADZONE));
  const factor = scaled / mag;
  return [x * factor, y * factor];
}

type HapticActuator = {
  effects?: string[];
  playEffect?: (
    type: string,
    params: Record<string, number>
  ) => Promise<string>;
};

let burstUntilMs = 0;
let lastContRumbleAt = 0;
let wasTriggerRumbling = false;

function getActuator(): HapticActuator | null {
  const pads = navigator.getGamepads ? navigator.getGamepads() : null;
  if (!pads) return null;
  for (let i = 0; i < pads.length; i++) {
    const pad = pads[i];
    if (pad && pad.connected) {
      return (pad as Gamepad & { vibrationActuator?: HapticActuator }).vibrationActuator ?? null;
    }
  }
  return null;
}

function playDualRumble(weak: number, strong: number, durationMs: number): void {
  const actuator = getActuator();
  if (!actuator?.playEffect) return;
  try {
    void actuator
      .playEffect("dual-rumble", {
        startDelay: 0,
        duration: durationMs,
        weakMagnitude: Math.max(0, Math.min(1, weak)),
        strongMagnitude: Math.max(0, Math.min(1, strong)),
      })
      ?.catch(() => {});
  } catch {
    // Ignore unsupported actuator errors
  }
}

export type ButtonRumbleKind = "face" | "bumper" | "system" | "triggerStop";

/**
 * Fires an immediate high-impact ERM burst on the physical gamepad with priority queueing.
 * Does NOT trigger visual grip waves (those are strictly isolated per-side in ControllerCanvas).
 */
export function triggerButtonRumble(kind: ButtonRumbleKind): void {
  const now = performance.now();
  let weak = 1.0;
  let strong = 0.55;
  let duration = 70;

  if (kind === "bumper") {
    weak = 1.0;
    strong = 0.8;
    duration = 85;
  } else if (kind === "system") {
    weak = 0.9;
    strong = 1.0;
    duration = 115;
  } else if (kind === "triggerStop") {
    weak = 1.0;
    strong = 1.0;
    duration = 130;
  }

  burstUntilMs = now + duration;
  playDualRumble(weak, strong, duration);
}

/**
 * Proportional continuous trigger rumble (~50ms refresh) + optional trigger-rumble impulse motors.
 * Never overwrites an active high-priority button burst.
 */
export function updateContinuousTriggerRumble(lt: number, rt: number): void {
  const now = performance.now();
  if (now < burstUntilMs) return;

  const power = Math.max(lt, rt);
  if (power > 0.12) {
    if (now - lastContRumbleAt < 50) return;
    lastContRumbleAt = now;
    wasTriggerRumbling = true;

    const weak = Math.min(1, 0.3 + 0.7 * power);
    const strong = Math.min(1, 0.2 + 0.75 * power);
    playDualRumble(weak, strong, 75);

    const actuator = getActuator();
    if (actuator?.playEffect && actuator.effects?.includes("trigger-rumble")) {
      try {
        void actuator
          .playEffect("trigger-rumble", {
            startDelay: 0,
            duration: 75,
            leftTrigger: Math.max(0, Math.min(1, lt)),
            rightTrigger: Math.max(0, Math.min(1, rt)),
          })
          ?.catch(() => {});
      } catch {
        // Fallback to dual-rumble already sent above
      }
    }
  } else if (wasTriggerRumbling) {
    wasTriggerRumbling = false;
    playDualRumble(0, 0, 1);
    const actuator = getActuator();
    if (actuator?.playEffect && actuator.effects?.includes("trigger-rumble")) {
      try {
        void actuator
          .playEffect("trigger-rumble", {
            startDelay: 0,
            duration: 1,
            leftTrigger: 0,
            rightTrigger: 0,
          })
          ?.catch(() => {});
      } catch {
        // Ignore
      }
    }
  }
}

/**
 * Triggers Test Haptics dual-rumble + both-grip visual haptic wave + sub-bass audio.
 */
export function triggerRumble(weak = 0.45, strong = 0.75, durationMs = 110, visualBoth = true): void {
  if (visualBoth) {
    store.hapticPulseAt = performance.now();
  }
  burstUntilMs = performance.now() + durationMs;
  soundEngine.playHapticPulse(Math.max(weak, strong));
  playDualRumble(weak, strong, durationMs);
}

/**
 * 3-Way Zero-Render Input & Rumble Engine:
 * 1. Physical Gamepad API (polled in WebGL loop via store.pollLiveInput)
 * 2. Keyboard Fallback Mapping
 * 3. Direct 3D Mesh Raycast Input (via store.pointerButtons)
 */
export function useGamepad(enabled: boolean): GamepadConnectionStatus {
  const [status, setStatus] = useState<GamepadConnectionStatus>({
    connected: false,
    label: "Interactive Demo Mode — Click 3D Controller or Use Keyboard",
  });

  useEffect(() => {
    const syncConnection = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : null;
      let connectedPad: Gamepad | null = null;
      if (pads) {
        for (let i = 0; i < pads.length; i++) {
          const p = pads[i];
          if (p && p.connected) {
            connectedPad = p;
            break;
          }
        }
      }
      if (connectedPad) {
        const rawClean = connectedPad.id.replace(/\(.*?\)/g, "").trim();
        const normalized = /xbox\s*360|xinput/i.test(rawClean)
          ? "Xbox Controller"
          : rawClean.slice(0, 32) || "Xbox Controller";
        setStatus({
          connected: true,
          label: `${normalized} Connected · 1000Hz`,
        });
      } else {
        setStatus({
          connected: false,
          label: "Interactive Demo Mode — Click 3D Controller or Use Keyboard",
        });
      }
    };

    syncConnection();
    window.addEventListener("gamepadconnected", syncConnection);
    window.addEventListener("gamepaddisconnected", syncConnection);
    return () => {
      window.removeEventListener("gamepadconnected", syncConnection);
      window.removeEventListener("gamepaddisconnected", syncConnection);
    };
  }, []);

  useEffect(() => {
    store.live = enabled;
    if (!enabled) {
      store.pollLiveInput = null;
      store.input.axes.fill(0);
      store.input.buttons.fill(0);
      store.pointerButtons.fill(0);
      return;
    }

    const keys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.altKey) return;
      if (PREVENT_KEYS.has(e.code)) e.preventDefault();
      soundEngine.unlock();
      keys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
    };
    const onBlur = () => {
      keys.clear();
      store.pointerButtons.fill(0);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    store.pollLiveInput = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : null;
      let pad: Gamepad | null = null;
      if (pads) {
        for (let i = 0; i < pads.length; i++) {
          const p = pads[i];
          if (p && p.connected) {
            pad = p;
            break;
          }
        }
      }

      const axes = store.input.axes;
      const btn = store.input.buttons;

      if (pad) {
        const [lx, ly] = applyRadialDeadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
        const [rx, ry] = applyRadialDeadzone(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
        axes[0] = lx;
        axes[1] = ly;
        axes[2] = rx;
        axes[3] = ry;
        for (let i = 0; i < 17; i++) {
          btn[i] = pad.buttons[i]?.value ?? 0;
        }
        btn[17] = 0;
        btn[18] = 0;
      } else {
        axes[0] = 0;
        axes[1] = 0;
        axes[2] = 0;
        axes[3] = 0;
        btn.fill(0);
      }

      // Keyboard fallback merged
      const kx = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
      const ky = (keys.has("KeyS") ? 1 : 0) - (keys.has("KeyW") ? 1 : 0);
      const rx = (keys.has("ArrowRight") ? 1 : 0) - (keys.has("ArrowLeft") ? 1 : 0);
      const ry = (keys.has("ArrowDown") ? 1 : 0) - (keys.has("ArrowUp") ? 1 : 0);
      if (kx) axes[0] = kx;
      if (ky) axes[1] = ky;
      if (rx) axes[2] = rx;
      if (ry) axes[3] = ry;

      keys.forEach((code) => {
        const idx = KEYMAP[code];
        if (idx !== undefined) btn[idx] = 1;
      });

      // Direct 3D Mesh Raycast input merged
      for (let i = 0; i < 19; i++) {
        if (store.pointerButtons[i] > btn[i]) {
          btn[i] = store.pointerButtons[i];
        }
      }
    };

    return () => {
      store.pollLiveInput = null;
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [enabled]);

  return status;
}
