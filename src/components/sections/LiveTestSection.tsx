import { useEffect, useRef, useState } from "react";
import { Play, Stop } from "../Icons";
import { store } from "../../lib/store";
import { soundEngine } from "../../lib/soundEngine";
import { triggerRumble, useGamepad } from "../../hooks/useGamepad";
import {
  gyroStateRef,
  isWebHidSupported,
  pairWebHidGyro,
  recenterGyro,
  setGyroEnabled,
  subscribeGyroStatus,
} from "../../lib/webHidGyro";

const TOUR_STEPS = [
  {
    id: "01",
    label: "Hall-Effect Sticks",
    prompt: "Move WASD, Arrow keys, or physical sticks · 0.00% Drift",
    activity: "stick" as const,
  },
  {
    id: "02",
    label: "Optical Switches",
    prompt: "Tap Space / Enter / Z / X or click ABXY in 3D · 0.1ms actuation",
    activity: "face" as const,
  },
  {
    id: "03",
    label: "1.2mm Trigger Stops",
    prompt: "Pull 1 / 2 or click LT / RT · Toggle 1.2mm Hair-Trigger lock",
    activity: "trigger" as const,
  },
  {
    id: "04",
    label: "Rear CNC Paddles",
    prompt: "Press R / F or click Left / Right Rear Paddles in 3D",
    activity: "paddle" as const,
  },
  {
    id: "05",
    label: "Free Play",
    prompt: "All inputs unlocked · Click 3D meshes, drag to orbit, test haptics",
    activity: null,
  },
];

type LiveTestSectionProps = {
  live: boolean;
  onToggleLive: () => void;
  sceneStyle: React.CSSProperties;
  liveClass: string;
};

export function LiveTestSection({
  live,
  onToggleLive,
  sceneStyle,
  liveClass,
}: LiveTestSectionProps) {
  const gamepadStatus = useGamepad(live);
  const [step, setStep] = useState(0);
  const [completed, setCompleted] = useState<boolean[]>([false, false, false, false, false]);
  const [hairTrigger, setHairTrigger] = useState(false);
  const [muted, setMuted] = useState(false);
  const [gyroEnabled, setGyroEnabledState] = useState(false);
  const [gyroInfo, setGyroInfo] = useState(() => ({
    connected: gyroStateRef.current.connected,
    deviceName: gyroStateRef.current.deviceName,
    mode: gyroStateRef.current.mode,
  }));

  // Direct DOM refs for Gyro degree readouts when Gyro Mode is ON (<= 15Hz)
  const pitchRef = useRef<HTMLSpanElement>(null);
  const rollRef = useRef<HTMLSpanElement>(null);
  const yawRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    store.liveTourStep = step;
  }, [step]);

  useEffect(() => {
    store.hairTrigger = hairTrigger;
  }, [hairTrigger]);

  useEffect(() => {
    return subscribeGyroStatus(() => {
      setGyroInfo({
        connected: gyroStateRef.current.connected,
        deviceName: gyroStateRef.current.deviceName,
        mode: gyroStateRef.current.mode,
      });
    });
  }, []);

  useEffect(() => {
    if (!live && gyroEnabled) {
      setGyroEnabledState(false);
      store.gyroEnabled = false;
      setGyroEnabled(false);
    }
  }, [live, gyroEnabled]);

  // Auto-advance guided tour on physical input completion
  useEffect(() => {
    if (!live) {
      store.onInputActivity = null;
      return;
    }

    store.onInputActivity = (kind) => {
      const current = TOUR_STEPS[store.liveTourStep];
      if (!current || current.activity !== kind) return;

      setCompleted((prev) => {
        if (prev[store.liveTourStep]) return prev;
        const next = [...prev];
        next[store.liveTourStep] = true;
        return next;
      });

      if (store.liveTourStep < 4) {
        const nextIdx = store.liveTourStep + 1;
        store.liveTourStep = nextIdx;
        setStep(nextIdx);
      }
    };

    return () => {
      store.onInputActivity = null;
    };
  }, [live]);

  // 15Hz direct DOM telemetry update (Gyro degree readouts only when Gyro Mode is ON)
  useEffect(() => {
    if (!live || !gyroEnabled) return;
    const id = window.setInterval(() => {
      const g = gyroStateRef.current;
      const fmt = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}°`;
      if (pitchRef.current) pitchRef.current.textContent = fmt(g.pitchDeg);
      if (rollRef.current) rollRef.current.textContent = fmt(g.rollDeg);
      if (yawRef.current) yawRef.current.textContent = fmt(g.yawDeg);
    }, 66);
    return () => window.clearInterval(id);
  }, [live, gyroEnabled]);

  const handleLaunchClick = () => {
    soundEngine.unlock();
    if (!live) {
      store.bootScanAt = performance.now();
      store.liveTourStep = 0;
      store.hudEvent.at = -1;
      store.hudEvent.spikeAt = -1;
      setStep(0);
      soundEngine.playBootScan();
    } else {
      store.bootScanAt = -1;
    }
    onToggleLive();
  };

  const handleToggleHairTrigger = () => {
    soundEngine.unlock();
    const next = !hairTrigger;
    setHairTrigger(next);
    store.hairTrigger = next;
    soundEngine.playTriggerStop(next);
    triggerRumble(0.3, 0.5, 65);
  };

  const handleToggleMute = () => {
    const nextMuted = soundEngine.toggleMute();
    setMuted(nextMuted);
  };

  const handleTestHaptics = () => {
    soundEngine.unlock();
    triggerRumble(0.6, 0.9, 140);
  };

  const handleToggleGyro = () => {
    soundEngine.unlock();
    soundEngine.playSwitchClick(1.08);
    const next = !gyroEnabled;
    setGyroEnabledState(next);
    store.gyroEnabled = next;
    setGyroEnabled(next);
  };

  const handlePairWebHid = async () => {
    soundEngine.unlock();
    soundEngine.playSwitchClick(1.12);
    await pairWebHidGyro();
  };

  const handleRecenterGyro = () => {
    soundEngine.unlock();
    soundEngine.playSwitchClick(1.04);
    recenterGyro();
  };

  const currentStep = TOUR_STEPS[step];
  const statusLabel = /xbox\s*360/i.test(gamepadStatus.label)
    ? "Xbox Controller Connected · 1000Hz"
    : gamepadStatus.label;

  return (
    <section
      className="pointer-events-none absolute inset-0 z-30"
      aria-label="Live test"
      style={sceneStyle}
    >
      {/* Left Editorial Header & Launch CTA */}
      <div
        className={`absolute left-[5.5%] top-1/2 -translate-y-1/2 max-sm:left-6 max-sm:top-auto max-sm:bottom-[15%] max-sm:translate-y-0 transition-colors duration-300 ${liveClass}`}
      >
        {/* Bare editorial status micro-label (no pill box) */}
        <div
          className={`mb-3 flex max-w-[260px] items-center gap-2 text-[10px] font-medium uppercase leading-[1.35] tracking-[0.14em] transition-colors duration-300 ${
            live ? "text-white/75" : "text-[#5A5F68]"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              gamepadStatus.connected
                ? "bg-[#58c947] shadow-[0_0_6px_rgba(88,201,71,0.65)]"
                : live
                  ? "bg-white/30"
                  : "bg-[#14181b]/30"
            }`}
          />
          <span>{statusLabel}</span>
        </div>

        <h2
          className={`serif text-[clamp(30px,3.6vw,50px)] leading-[1.06] transition-colors duration-300 ${
            live ? "text-[#F4F6F8]" : "text-[#12161a]"
          }`}
        >
          Feel every
          <br />
          millisecond.
        </h2>
        <p
          className={`mt-4 max-w-[245px] text-[clamp(13px,1.15vw,15.5px)] leading-[1.4] transition-colors duration-300 ${
            live ? "text-white/75" : "text-[#2a3237]"
          }`}
        >
          {live
            ? currentStep.prompt
            : "Plug in any controller or click the 3D hardware to test every switch live."}
        </p>

        {/* Single primary Launch/Stop CTA */}
        <button
          onClick={handleLaunchClick}
          data-nodrag
          className={`group mt-6 inline-flex items-center gap-2.5 rounded-full border py-2 pl-2 pr-5 text-[12.5px] font-medium transition active:scale-[0.98] cursor-pointer ${
            live
              ? "border-white/15 bg-white/[0.08] text-white/95! backdrop-blur-sm hover:bg-white/[0.14] hover:shadow-[0_0_24px_rgba(216,243,40,0.18)]"
              : "border-black/25 bg-white/70 text-[#12161a]! hover:bg-white hover:shadow-md"
          }`}
        >
          <span
            className={`grid h-5 w-5 place-items-center rounded-full ${
              live ? "bg-[#D8F328] text-[#0D1014]!" : "bg-[#14181b] text-white!"
            }`}
          >
            {live ? <Stop size={11} /> : <Play size={11} className="ml-px" />}
          </span>
          {live ? "Stop Live Input" : "Launch Live Input Mode"}
        </button>

        {/* Quiet inline hairline controls (no pill clutter) */}
        {live && (
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-white/15 pt-3 text-[11.5px] font-medium text-white/80">
            <button
              onClick={handleToggleHairTrigger}
              data-nodrag
              className="link-u inline-flex items-center gap-1.5 cursor-pointer text-white/85! hover:text-white!"
              data-active={hairTrigger}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  hairTrigger ? "bg-[#D8F328] shadow-[0_0_8px_rgba(216,243,40,0.8)]" : "bg-white/30"
                }`}
              />
              <span>{hairTrigger ? "1.2mm Hair-Trigger" : "8.0mm Full Analog"}</span>
            </button>
            <span className="text-white/25" aria-hidden>
              /
            </span>
            <button
              onClick={handleTestHaptics}
              data-nodrag
              className="link-u cursor-pointer text-white/85! hover:text-white!"
            >
              Test Haptics
            </button>
            <span className="text-white/25" aria-hidden>
              /
            </span>
            <button
              onClick={handleToggleMute}
              data-nodrag
              className="link-u cursor-pointer text-white/85! hover:text-white!"
            >
              {muted ? "Audio: Off" : "Audio: On"}
            </button>
            <span className="text-white/25" aria-hidden>
              /
            </span>
            <button
              onClick={handleToggleGyro}
              data-nodrag
              className="link-u inline-flex items-center gap-1.5 cursor-pointer text-white/85! hover:text-white!"
              data-active={gyroEnabled}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  gyroEnabled ? "bg-[#D8F328] shadow-[0_0_8px_rgba(216,243,40,0.8)]" : "bg-white/30"
                }`}
              />
              <span>{gyroEnabled ? "Gyro Mode: ON" : "Gyro Mode: OFF"}</span>
            </button>
            {gyroEnabled && (
              <>
                {isWebHidSupported() && (
                  <button
                    onClick={handlePairWebHid}
                    data-nodrag
                    className="link-u cursor-pointer text-white/85! hover:text-white!"
                  >
                    {gyroInfo.connected ? "Switch IMU" : "Pair WebHID"}
                  </button>
                )}
                <button
                  onClick={handleRecenterGyro}
                  data-nodrag
                  title="Recenter Gyro Zero"
                  className="link-u inline-flex items-center gap-1 cursor-pointer text-[#D8F328]! hover:text-white!"
                >
                  <span aria-hidden>⌖</span>
                  <span>Recenter</span>
                </button>
              </>
            )}
          </div>
        )}
        {live && gyroEnabled && (
          <div className="mt-2 flex items-center gap-1.5 text-[10px] font-medium tracking-[0.04em] text-white/65">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                gyroInfo.mode === "webhid"
                  ? "bg-[#58c947] shadow-[0_0_6px_rgba(88,201,71,0.65)]"
                  : "bg-[#D8F328]"
              }`}
            />
            <span>
              {gyroInfo.mode === "webhid"
                ? `Hardware 6-Axis IMU · ${gyroInfo.deviceName}`
                : "6-Axis Sim Active · Pair DualSense/Switch Pro for Hardware IMU"}
            </span>
          </div>
        )}
      </div>

      {/* Bottom Editorial Hairline Strip: Single-Row 5-Step Rail + Inline Telemetry */}
      {live && (
        <div
          data-nodrag
          className="pointer-events-auto absolute bottom-6 left-[5.5%] right-[5.5%] flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-white/15 pt-3 max-sm:left-6 max-sm:right-6"
        >
          {/* Single-row typographic step rail */}
          <nav
            aria-label="Hardware tour steps"
            className="flex items-center gap-5 overflow-x-auto whitespace-nowrap py-0.5"
          >
            {TOUR_STEPS.map((item, idx) => {
              const isActive = step === idx;
              const isDone = completed[idx];
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.playSwitchClick(1.05);
                    setStep(idx);
                    store.liveTourStep = idx;
                  }}
                  className={`relative inline-flex items-center gap-1.5 pb-1 text-[11.5px] tracking-[-0.01em] transition-colors cursor-pointer ${
                    isActive
                      ? "font-semibold text-[#F4F6F8]!"
                      : "font-medium text-white/60! hover:text-white/90!"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full transition-colors ${
                      isActive
                        ? "bg-[#D8F328] shadow-[0_0_8px_rgba(216,243,40,0.8)]"
                        : isDone
                          ? "bg-[#58c947]"
                          : "bg-white/20"
                    }`}
                  />
                  <span className="font-mono text-[10px] opacity-60">{item.id}</span>
                  <span>{item.label}</span>
                  {isActive && (
                    <span className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[#D8F328]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Gyro degree readouts only when Gyro Mode is ON (bottom-right telemetry bar removed) */}
          {gyroEnabled && (
            <div className="flex items-center gap-4 font-mono text-[10.5px] tabular-nums text-white/65 whitespace-nowrap max-md:hidden">
              <span>
                PITCH <strong ref={pitchRef} className="font-medium text-[#D8F328]">+0.0°</strong>
              </span>
              <span>
                ROLL <strong ref={rollRef} className="font-medium text-[#D8F328]">+0.0°</strong>
              </span>
              <span>
                YAW <strong ref={yawRef} className="font-medium text-[#D8F328]">+0.0°</strong>
              </span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
