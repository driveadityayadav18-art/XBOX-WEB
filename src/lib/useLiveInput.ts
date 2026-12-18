import { useEffect } from "react";
import { store } from "./store";

export type HudSnapshot = {
  source: "gamepad" | "keyboard";
  id: string;
  axes: number[];
  buttons: number[];
  connected: boolean;
  waiting: boolean;
};

const KEYMAP: Record<string, number> = {
  KeyJ: 0, Space: 0, KeyK: 1, KeyU: 2, KeyI: 3, KeyQ: 4, KeyE: 5, KeyZ: 6, KeyC: 7,
  KeyN: 8, KeyM: 9, KeyT: 12, KeyG: 13, KeyF: 14, KeyH: 15, KeyL: 16,
};
const PREVENT = new Set(["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

const dead = (v: number) => (Math.abs(v) < 0.09 ? 0 : v);

const hudListeners = new Set<(snap: HudSnapshot) => void>();
export function subscribeHud(fn: (snap: HudSnapshot) => void) {
  hudListeners.add(fn);
  return () => {
    hudListeners.delete(fn);
  };
}

/**
 * Registers keyboard listeners and attaches `store.pollLiveInput` so the
 * WebGL render loop polls Gamepad + keyboard at full 60/120fps without a
 * second requestAnimationFrame loop or React setState per frame.
 */
export function useLiveInput(enabled: boolean) {
  useEffect(() => {
    store.live = enabled;
    if (!enabled) {
      store.pollLiveInput = null;
      store.input.axes.fill(0);
      store.input.buttons.fill(0);
      return;
    }

    const keys = new Set<string>();
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (PREVENT.has(e.code)) e.preventDefault();
      keys.add(e.code);
    };
    const up = (e: KeyboardEvent) => keys.delete(e.code);
    const blur = () => keys.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);

    let lastHud = 0;
    const poll = () => {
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
        for (let i = 0; i < 4; i++) axes[i] = dead(pad.axes[i] ?? 0);
        for (let i = 0; i < 17; i++) btn[i] = pad.buttons[i]?.value ?? 0;
      } else {
        axes[0] = 0;
        axes[1] = 0;
        axes[2] = 0;
        axes[3] = 0;
        btn.fill(0);
      }

      // keyboard (merged)
      const kx = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
      const ky = (keys.has("KeyS") ? 1 : 0) - (keys.has("KeyW") ? 1 : 0);
      const rx = (keys.has("ArrowRight") ? 1 : 0) - (keys.has("ArrowLeft") ? 1 : 0);
      const ry = (keys.has("ArrowDown") ? 1 : 0) - (keys.has("ArrowUp") ? 1 : 0);
      if (kx) axes[0] = kx;
      if (ky) axes[1] = ky;
      if (rx) axes[2] = rx;
      if (ry) axes[3] = ry;
      keys.forEach((c) => {
        const i = KEYMAP[c];
        if (i !== undefined) btn[i] = 1;
      });

      const now = performance.now();
      if (hudListeners.size > 0 && now - lastHud >= 50) {
        lastHud = now;
        let activeInput = !!pad;
        if (!activeInput) {
          for (let i = 0; i < 4; i++) {
            if (axes[i] !== 0) {
              activeInput = true;
              break;
            }
          }
          if (!activeInput) {
            for (let i = 0; i < 17; i++) {
              if (btn[i] !== 0) {
                activeInput = true;
                break;
              }
            }
          }
        }
        const snap: HudSnapshot = {
          source: pad ? "gamepad" : "keyboard",
          id: pad ? pad.id.replace(/\(.*?\)/g, "").trim().slice(0, 38) : "",
          axes,
          buttons: btn,
          connected: !!pad,
          waiting: !activeInput,
        };
        hudListeners.forEach((fn) => fn(snap));
      }
    };

    store.pollLiveInput = poll;

    return () => {
      store.pollLiveInput = null;
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      store.live = false;
      store.input.axes.fill(0);
      store.input.buttons.fill(0);
    };
  }, [enabled]);
}
