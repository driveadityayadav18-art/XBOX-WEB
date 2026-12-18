import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import ControllerCanvas from "./components/ControllerCanvas";
import ReserveDialog from "./components/ReserveDialog";
import SmoothScroll from "./components/SmoothScroll";
import TechText from "./components/TechText";
import { Arrow, Bag, Mark, Play } from "./components/Icons";
import { clamp, easeScene, store, type Mode } from "./lib/store";
import { LiveTestSection } from "./components/sections/LiveTestSection";
import skyClouds from "./assets/sky-clouds.webp";
import skyHaze from "./assets/sky-haze.webp";

gsap.registerPlugin(ScrollTrigger);

const NAV = [
  { label: "Series A", scene: 0 },
  { label: "Craft", scene: 1 },
  { label: "Live Test", scene: 3 },
  { label: "Reserve", scene: 4 },
];
const NAV_ACTIVE = [0, 1, 1, 2, 3];
const SEGMENTS = 4;

const SPECS: { key: string; text: [string, string] }[] = [
  { key: "hall", text: ["Magnetic Hall-Effect Sticks", "0.00% mechanical drift"] },
  { key: "optical", text: ["Optical Micro-Switches", "0.1mm actuation travel"] },
  { key: "polling", text: ["Native 1000Hz Polling", "1ms wireless lock"] },
];

const TABLE = [
  ["Weight", "285g"],
  ["Polling Rate", "1000Hz Wired & 2.4GHz"],
  ["Thumbsticks", "Magnetic Hall-Effect"],
  ["Switches", "Optical Tactile"],
  ["Battery", "40 Hours USB-C"],
  ["Compatibility", "Xbox Series X|S, Windows PC"],
];

/** helper: stagger-per-letter giant headline */
function Giant({ text, w, fontSize, className = "", style }: { text: string; w: string; fontSize: number; className?: string; style?: React.CSSProperties }) {
  return (
    <div
      className={`display-type absolute left-0 right-0 text-center whitespace-pre text-white select-none ${className}`}
      style={{ fontSize, lineHeight: 0.74, ["--w" as string]: `var(${w})`, ...style }}
      aria-hidden
    >
      {text.split("").map((ch, i) => (
        <span
          key={i}
          className="inline-block"
          style={{
            ["--p" as string]: `clamp(0, calc(var(--w) * 2.4 - ${i} * 0.11), 1)`,
            opacity: "var(--p)",
            transform: "translate3d(0, calc((1 - var(--p)) * 0.32em), 0)",
          }}
        >
          {ch}
        </span>
      ))}
    </div>
  );
}

export default function App() {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const heroTypeRef = useRef<HTMLDivElement>(null);
  const zeroDriftTypeRef = useRef<HTMLDivElement>(null);
  const seriesATypeRef = useRef<HTMLDivElement>(null);
  const zeroDriftCopyRef = useRef<HTMLDivElement>(null);
  const triggersCopyRef = useRef<HTMLDivElement>(null);
  const reserveCopyRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [fontSize, setFontSize] = useState(150);
  const [fontSizeZ, setFontSizeZ] = useState(140);
  const measureZRef = useRef<HTMLSpanElement>(null);
  const [mode, setModeState] = useState<Mode>("short");
  const [live, setLive] = useState(false);
  const [reserveOpen, setReserveOpen] = useState(false);
  const [bag, setBag] = useState(0);
  const [hl, setHl] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  // --- GSAP ScrollTrigger master choreography --------------------------------
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const container = scrollContainerRef.current;
    if (!stage || !container) return;

    let lastActive = -1;
    const lastVars: Record<string, string> = {};
    const setVar = (k: string, v: number) => {
      const str = v.toFixed(4);
      if (lastVars[k] !== str) {
        lastVars[k] = str;
        stage.style.setProperty(k, str);
      }
    };

    const applyProgress = (progress: number) => {
      const raw = clamp(progress) * SEGMENTS;
      const s = easeScene(raw);
      store.s = s;
      for (let k = 0; k <= 4; k++) {
        const d = Math.abs(s - k);
        setVar(`--w${k}`, clamp(1 - d * 2.4));
        setVar(`--b${k}`, clamp(1 - d));
      }
      setVar("--bA", clamp(clamp(1 - Math.abs(s)) + clamp(1 - Math.abs(s - 4))));
      const a = Math.round(s);
      if (a !== lastActive) {
        lastActive = a;
        setActive(a);
      }
    };

    const ctx = gsap.context(() => {
      applyProgress(0);
      ScrollTrigger.create({
        trigger: container,
        start: "top top",
        end: "bottom bottom",
        scrub: true,
        onUpdate: (self) => applyProgress(self.progress),
      });

      // Multi-speed depth parallax (-45px -> +45px) on giant display headlines
      const sections = container.children;
      const headlineMap = [
        [heroTypeRef.current, sections[0]],
        [zeroDriftTypeRef.current, sections[1]],
        [seriesATypeRef.current, sections[4]],
      ] as const;
      for (const [el, trig] of headlineMap) {
        if (!el || !trig) continue;
        gsap.fromTo(
          el,
          { y: -45 },
          {
            y: 45,
            ease: "none",
            scrollTrigger: {
              trigger: trig,
              start: "top bottom",
              end: "bottom top",
              scrub: 1.15,
            },
          }
        );
      }

      // Soft once-triggered entrance on foreground editorial copy blocks
      const copyMap = [
        [zeroDriftCopyRef.current, sections[1]],
        [triggersCopyRef.current, sections[2]],
        [reserveCopyRef.current, sections[4]],
      ] as const;
      for (const [el, trig] of copyMap) {
        if (!el || !trig) continue;
        ScrollTrigger.create({
          trigger: trig,
          start: "top 68%",
          once: true,
          onEnter: () => {
            gsap.fromTo(
              el,
              { y: 28, opacity: 0 },
              { y: 0, opacity: 1, duration: 0.8, ease: "power3.out", clearProps: "transform,opacity" }
            );
          },
        });
      }
    }, container);

    return () => ctx.revert();
  }, []);

  // --- fit the giant type to the stage width ----------------------------------
  useLayoutEffect(() => {
    const fit = () => {
      const stage = stageRef.current;
      const m = measureRef.current;
      if (!stage || !m) return;
      const w = m.getBoundingClientRect().width;
      if (w > 0) setFontSize((100 * stage.clientWidth * 0.888) / w);
      const z = measureZRef.current?.getBoundingClientRect().width ?? 0;
      if (z > 0) setFontSizeZ((100 * stage.clientWidth * 0.888) / z);
      store.narrow = window.innerWidth < 760;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(stageRef.current!);
    window.addEventListener("resize", fit);
    document.fonts?.ready.then(fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, []);

  // --- navigation ---------------------------------------------------------------
  const goTo = useCallback((scene: number) => {
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const targetY = (scene / SEGMENTS) * max;
    if (store.lenis) {
      store.lenis.scrollTo(targetY, { duration: 1.25 });
    } else {
      window.scrollTo({ top: targetY, behavior: "smooth" });
    }
  }, []);

  const setMode = (m: Mode) => {
    store.mode = m;
    setModeState(m);
  };

  const hover = (key: string | null) => {
    store.highlight = key;
    setHl(key);
  };

  useEffect(() => {
    if (active !== 3 && live) setLive(false);
  }, [active, live]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setReserveOpen(false);
        setLive(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // --- pointer: parallax + drag-to-rotate --------------------------------------
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const onPointerMove = (e: React.PointerEvent) => {
    const r = stageRef.current!.getBoundingClientRect();
    store.pointer.x = ((e.clientX - r.left) / r.width - 0.5) * 2;
    store.pointer.y = ((e.clientY - r.top) / r.height - 0.5) * 2;
    if (dragRef.current) {
      const dx = e.clientX - dragRef.current.x;
      const dy = e.clientY - dragRef.current.y;
      dragRef.current = { x: e.clientX, y: e.clientY };
      store.drag.yaw += dx * 0.011;
      store.drag.pitch = clamp(store.drag.pitch + dy * 0.006, -0.7, 0.7);
    }
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button,a,input,[data-nodrag]")) return;
    dragRef.current = { x: e.clientX, y: e.clientY };
    store.drag.active = true;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const endDrag = () => {
    dragRef.current = null;
    store.drag.active = false;
  };

  const play = () => {
    store.spinAt = performance.now();
  };

  const navIdx = NAV_ACTIVE[active];

  const sceneStyle = (k: number, dy = 26): React.CSSProperties => ({
    opacity: `var(--w${k})`,
    transform: `translate3d(0, calc((1 - var(--w${k})) * ${dy}px), 0)`,
    willChange: "transform, opacity",
  });
  const live3 = (k: number) => (active === k ? "pointer-events-auto" : "pointer-events-none");

  return (
    <>
      <SmoothScroll />

      {/* 5-section vertical scroll track */}
      <div ref={scrollContainerRef} aria-hidden>
        <div className="min-h-screen h-[128vh]" />
        <div className="min-h-screen h-[128vh]" />
        <div className="min-h-screen h-[128vh]" />
        <div className="min-h-screen h-[128vh]" />
        <div className="min-h-screen h-[128vh]" />
      </div>

      <div
        ref={stageRef}
        onPointerMove={onPointerMove}
        onPointerDown={onPointerDown}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={() => {
          store.pointer.x = 0;
          store.pointer.y = 0;
        }}
        className="fixed inset-0 z-10 w-full min-h-screen overflow-hidden bg-[#e9edef]"
        style={{ cursor: "grab", touchAction: "pan-y", ["--bA" as string]: 1 }}
      >
        {/* ---------- backgrounds (z-0 user .webp assets + high-contrast studio grading) ---------- */}
        <div
          className="absolute inset-0 z-0"
          style={{
            background: "linear-gradient(180deg, #586D7E 0%, #8396A4 48%, #CFD7DD 82%, #E6EAEE 100%)",
          }}
        />
        {/* Hero & Reserve user-provided sky-clouds.webp at full rich contrast */}
        <div
          className="absolute inset-0 z-0 bg-cover bg-bottom scale-[1.01]"
          style={{ backgroundImage: `url(${skyClouds})`, opacity: "var(--bA)", willChange: "opacity" }}
        />
        <div
          className="absolute inset-0 z-0"
          style={{
            background: "linear-gradient(180deg, rgba(66,84,99,0.20) 0%, rgba(110,130,145,0.06) 40%, transparent 68%)",
            opacity: "var(--bA)",
            willChange: "opacity",
          }}
        />

        {/* ZERO DRIFT: cool silver-slate gradient + sculpted top clouds (sky-haze.webp) */}
        <div
          className="absolute inset-0 z-0"
          style={{
            background: "linear-gradient(180deg, #9aa8b4 0%, #b6c2cc 24%, #cfd7de 54%, #e5eaee 100%)",
            opacity: "var(--b1)",
            willChange: "opacity",
          }}
        />
        <div
          className="absolute inset-0 z-0 bg-cover bg-top scale-[1.01]"
          style={{
            backgroundImage: `url(${skyHaze})`,
            opacity: "var(--b1)",
            mixBlendMode: "normal",
            maskImage: "linear-gradient(180deg, rgba(0,0,0,0.96) 0%, rgba(0,0,0,0.90) 14%, rgba(0,0,0,0.34) 24%, rgba(0,0,0,0) 34%)",
            WebkitMaskImage: "linear-gradient(180deg, rgba(0,0,0,0.96) 0%, rgba(0,0,0,0.90) 14%, rgba(0,0,0,0.34) 24%, rgba(0,0,0,0) 34%)",
            willChange: "opacity",
          }}
        />

        {/* Triggers: warm architectural stone studio backdrop */}
        <div
          className="absolute inset-0 z-0"
          style={{
            background: "linear-gradient(180deg, #dfddd6 0%, #e8e6df 54%, #dad7ce 100%)",
            opacity: "var(--b2)",
            willChange: "opacity",
          }}
        />
        <div
          className="absolute inset-0 z-0"
          style={{
            background: "radial-gradient(75% 60% at 56% 42%, rgba(255,253,247,0.52), transparent 72%)",
            opacity: "var(--b2)",
            willChange: "opacity",
          }}
        />

        {/* Live Input Mode: bright cool-silver architectural studio gradient + center spotlight */}
        <div
          className="absolute inset-0 z-0"
          style={{
            background: "linear-gradient(180deg, #eef1f3 0%, #eef1f4 52%, #e4e8ec 100%)",
            opacity: "var(--b3)",
            willChange: "opacity",
          }}
        />
        <div
          className="absolute z-0 -left-[10%] -top-[30%] h-[120%] w-[60%] rotate-[18deg] bg-[radial-gradient(ellipse_62%_72%_at_50%_32%,rgba(255,255,255,0.78),transparent_72%)]"
          style={{ opacity: "var(--b3)" }}
        />

        {/* ---------- giant type (z-10: in front of z-0 CSS sky, behind z-20 3D controller) ---------- */}
        <span ref={measureRef} className="display-type invisible absolute whitespace-nowrap" style={{ fontSize: 100 }} aria-hidden>
          PRECISION
        </span>
        <span ref={measureZRef} className="display-type invisible absolute whitespace-nowrap" style={{ fontSize: 100 }} aria-hidden>
          ZERO DRIFT
        </span>
        <div className="pointer-events-none absolute inset-0 z-10">
          <div ref={heroTypeRef} className="absolute inset-0 will-change-transform">
            <Giant text="PRECISION" w="--w0" fontSize={fontSize} style={{ top: "15.5%" }} />
          </div>
          <div ref={zeroDriftTypeRef} className="absolute inset-0 will-change-transform">
            <Giant text="ZERO DRIFT" w="--w1" fontSize={fontSizeZ} style={{ top: "14.5%", color: "#fff" }} />
          </div>
        </div>

        {/* ---------- floor shadows (grounded & aligned per section) ---------- */}
        {/* Triggers: realistic contact shadow shifted LEFT directly beneath the rear-angled controller */}
        <div
          className="pointer-events-none absolute left-[30.5%] top-[71%] z-10 h-[12%] w-[39%] -translate-x-1/2 -rotate-[12deg] rounded-[50%] bg-[radial-gradient(closest-side,rgba(35,34,30,0.22),rgba(35,34,30,0.06)_60%,transparent)] max-md:left-1/2 max-md:top-[56%] max-md:w-[68%]"
          style={{ opacity: "var(--b2)" }}
        />
        <div
          className="pointer-events-none absolute left-[29.5%] top-[71.5%] z-10 h-[6.5%] w-[28%] -translate-x-1/2 -rotate-[12deg] rounded-[50%] bg-[radial-gradient(closest-side,rgba(24,23,20,0.28),rgba(24,23,20,0.08)_55%,transparent)] max-md:left-1/2 max-md:top-[56.5%] max-md:w-[50%]"
          style={{ opacity: "var(--b2)" }}
        />
        {/* Live Test: soft centered contact shadow beneath controller */}
        <div
          className="pointer-events-none absolute left-1/2 top-[70%] z-10 h-[8%] w-[34%] -translate-x-1/2 rounded-[50%] bg-[radial-gradient(closest-side,rgba(38,48,58,0.22),rgba(38,48,58,0.06)_58%,transparent)] max-md:top-[58%] max-md:w-[58%]"
          style={{ opacity: "var(--b3)" }}
        />
        <div className="pointer-events-none absolute inset-0" style={{ opacity: "var(--w3)" }}>
          {[
            [34, 66, 6, 0],
            [60, 24, 5, 40],
            [78, 40, 4, 12],
            [26, 70, 5, 25],
            [92, 78, 6, 10],
            [66, 82, 4, 0],
            [48, 16, 4, 45],
            [74, 68, 5, 18],
          ].map(([x, y, s, r], i) => (
            <span
              key={i}
              className={`absolute ${i % 2 === 0 ? "bg-[#9ba7b2]/35" : "bg-white/95 shadow-[0_1px_4px_rgba(20,30,40,0.14)]"}`}
              style={{
                left: `${x}%`,
                top: `${y}%`,
                width: s,
                height: s,
                ["--r" as string]: `${r}deg`,
                transform: `rotate(${r}deg)`,
                borderRadius: i % 3 === 0 ? 1 : 99,
                animation: `drift ${7 + i * 1.3}s ease-in-out ${i * -1.1}s infinite`,
              }}
            />
          ))}
        </div>

        {/* ---------- 3D controller ---------- */}
        <ControllerCanvas onReady={() => setReady(true)} />

        {/* ---------- navigation ---------- */}
        <header className="absolute inset-x-0 top-0 z-40 h-[56px]">
          <div
            className="absolute inset-0 border-b border-[rgba(25,35,45,0.22)]"
            style={{ background: "rgba(255,255,255,calc(0.10 + 0.14 * var(--b1) + 0.30 * var(--b2) + 0.62 * var(--b3)))" }}
          />
          <div className="relative flex h-full items-center justify-between px-[5.5%] max-sm:px-5">
            <button onClick={() => goTo(0)} aria-label="Home" className="text-[#14181b] transition-transform hover:scale-110">
              <Mark />
            </button>
            <nav className="absolute left-1/2 flex -translate-x-1/2 items-center text-[13px] max-sm:text-[12px]">
              {NAV.map((n, i) => (
                <div key={n.label} className="flex items-center">
                  {i > 0 && <span className="mx-3.5 h-[3px] w-[3px] rounded-full bg-black/35 max-sm:mx-2" />}
                  <button
                    onClick={() => goTo(n.scene)}
                    data-active={navIdx === i && active !== 0 ? "true" : "false"}
                    className={`link-u transition-colors ${navIdx === i ? "text-[#0f1316]" : "text-[#3a4147]/80 hover:text-[#0f1316]"}`}
                    style={{ fontWeight: navIdx === i ? 500 : 400 }}
                  >
                    {n.label}
                  </button>
                </div>
              ))}
            </nav>
            <button onClick={() => setReserveOpen(true)} aria-label={`Bag, ${bag} items`} className="relative text-[#14181b] transition-transform hover:scale-110">
              <Bag />
              {bag > 0 && (
                <span className="absolute -right-2 -top-2 grid h-4 min-w-4 place-items-center rounded-full bg-[#14181b] px-1 text-[9.5px] font-medium text-[#c9f000]">
                  {bag}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* ================= SCENE 0 · Precision ================= */}
        <section className={`absolute inset-0 z-30 ${live3(0)} pointer-events-none`} aria-label="Precision" style={sceneStyle(0)}>
          <div className="rise absolute left-[5.5%] top-[49.5%] max-sm:bottom-[22%] max-sm:top-auto max-sm:left-6" style={{ animationDelay: "0.5s" }}>
            <h2 className="serif text-[clamp(26px,2.8vw,39px)] leading-[1.09] text-[#111214]">
              Precision is not
              <br />
              optional.
            </h2>
            <p className="mt-2.5 text-[12px] tracking-[0.01em] text-[#111214]/80">Xbox Series A — $169</p>
          </div>
          <button
            onClick={play}
            aria-label="Play controller showreel"
            className={`group absolute bottom-[9%] left-1/2 grid h-[62px] w-[62px] -translate-x-1/2 place-items-center rounded-full bg-white text-[#14181b] shadow-[0_10px_30px_-8px_rgba(20,30,40,0.35)] transition-transform hover:scale-110 active:scale-95 ${active === 0 ? "pointer-events-auto" : "pointer-events-none"}`}
          >
            <span className="absolute inset-0 rounded-full bg-white/50" style={{ animation: "pulse-ring 2.4s ease-out infinite" }} />
            <Play className="relative ml-[2px]" size={22} />
          </button>
        </section>

        {/* ================= SCENE 1 · Zero drift ================= */}
        <section className="pointer-events-none absolute inset-0 z-30" aria-label="Zero drift" style={sceneStyle(1)}>
          <div ref={zeroDriftCopyRef} className={`absolute bottom-[10%] left-[5.5%] w-[min(340px,44%)] max-sm:left-6 max-sm:w-[calc(100%-48px)] ${live3(1)}`}>
            <h2 className="serif text-[clamp(24px,2.7vw,36px)] leading-[1.1] text-[#12161a]">
              Built to outlast a
              <br />
              million inputs.
            </h2>
            <ul className="mt-5" data-nodrag>
              {SPECS.map((s) => (
                <li key={s.key} className="border-t border-black/18 last:border-b">
                  <button
                    className="group flex w-full items-center justify-between gap-3 py-[11px] text-left text-[11.5px] whitespace-nowrap leading-tight text-[#12161a]"
                    onMouseEnter={() => hover(s.key)}
                    onMouseLeave={() => hover(null)}
                    onFocus={() => hover(s.key)}
                    onBlur={() => hover(null)}
                    onClick={() => hover(hl === s.key ? null : s.key)}
                  >
                    <span>
                      {s.text[0]} — {s.text[1]}
                    </span>
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full transition-all duration-300 ${
                        hl === s.key
                          ? "scale-150 bg-[#a9d000] opacity-100 shadow-[0_0_10px_2px_rgba(190,235,0,0.8)]"
                          : "bg-black/25 opacity-0 group-hover:opacity-100"
                      }`}
                    />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ================= SCENE 2 · Craft ================= */}
        <section className="pointer-events-none absolute inset-0 z-30" aria-label="Craft" style={sceneStyle(2)}>
          <div ref={triggersCopyRef} className={`absolute left-[65%] top-1/2 w-[27%] -translate-y-1/2 max-md:left-6 max-md:top-auto max-md:bottom-[6%] max-md:w-[calc(100%-48px)] max-md:translate-y-0 ${live3(2)}`}>
            <h2 className="serif text-[clamp(24px,2.7vw,38px)] leading-[1.09] text-[#12161a]">
              Two throws.
              <br />
              Instant lock.
            </h2>
            <p className="mt-4 text-[clamp(12.5px,1.08vw,14.5px)] leading-[1.55] text-[#1c2226]">
              A two-stage mechanical trigger stop adapts instantly to your playstyle. Toggle a short 1.2mm hair-trigger
              throw for rapid shooter response, or release to full 8.0mm analog travel for precision racing control.
            </p>
            <div className="mt-6 flex items-stretch" data-nodrag>
              {(
                [
                  ["short", "1.2", "Short-throw lock"],
                  ["full", "8.0", "Full analog travel"],
                ] as const
              ).map(([m, n, label], i) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  aria-pressed={mode === m}
                  className={`group text-left transition-opacity ${i === 1 ? "ml-6 border-l border-black/25 pl-6" : ""} ${mode === m ? "opacity-100" : "opacity-55 hover:opacity-85"}`}
                >
                  <div className="flex items-baseline gap-0.5 font-mono text-[18px] leading-none text-[#12161a]">
                    <span>{n}</span>
                    <span className="text-[12px] tracking-[0.02em]">MM</span>
                  </div>
                  <div className="mt-1.5 text-[11.5px] text-[#3a4147]">{label}</div>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* ================= SCENE 3 · Live test ================= */}
        <LiveTestSection
          live={live}
          onToggleLive={() => setLive((v) => !v)}
          sceneStyle={sceneStyle(3)}
          liveClass={live3(3)}
        />

        {/* ================= SCENE 4 · Reserve ================= */}
        <section className="pointer-events-none absolute inset-0 z-30 flex flex-col overflow-y-auto" aria-label="Specifications" style={sceneStyle(4, 18)}>
          {/* Symmetrical 3x2 Editorial Spec Matrix */}
          <div className="w-full px-8 md:px-14 pt-28 md:pt-32">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-10 gap-y-8">
              {TABLE.map(([label, value]) => (
                <div key={label} className="border-t border-[#111214]/15 pt-4">
                  <div className="text-[10px] font-medium uppercase tracking-[0.12em] text-[#5A5F68]">{label}</div>
                  <div className="mt-1.5 font-serif text-[clamp(1.25rem,1.65vw,1.6rem)] font-medium leading-tight tracking-[-0.015em] text-[#111214]">
                    {value}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Zone A: Clean Upper-Sky CTA Lockup */}
          <div ref={reserveCopyRef} className={`mt-14 md:mt-16 flex flex-col items-center text-center relative z-20 px-8 ${live3(4)}`}>
            <h3 className="font-serif text-[clamp(1.85rem,2.7vw,2.6rem)] font-medium leading-none tracking-[-0.02em] text-[#111214]">
              Xbox Series A — $189
            </h3>
            <button
              onClick={() => setReserveOpen(true)}
              data-nodrag
              className="group mt-5 inline-flex items-center gap-2.5 rounded-full bg-[#111214] px-7 py-3.5 text-[13px] font-medium tracking-[-0.01em] text-white! shadow-[0_12px_30px_rgba(17,18,20,0.18)] transition-all duration-200 hover:bg-[#1D2024] active:scale-[0.98] cursor-pointer"
            >
              <span className="h-2 w-2 rounded-full bg-[#D8F328]" aria-hidden />
              <span>Reserve Yours</span>
              <Arrow className="transition-transform duration-200 group-hover:translate-x-1" />
            </button>
          </div>

          {/* Zone B: Unobstructed Giant SERIES A Horizon Watermark */}
          <div ref={seriesATypeRef} className="mt-10 md:mt-12 relative z-10 select-none px-8 md:px-14 will-change-transform">
            {active === 4 ? (
              <div
                data-nodrag
                className="pointer-events-auto mx-auto w-full"
                style={{ height: Math.max(96, Math.round(fontSize * 0.92)) }}
              >
                <TechText
                  text="SERIES A"
                  fontFamily='"Archivo Wide", "Arial Black", sans-serif'
                  fontWeight={800}
                  fontSize={fontSize}
                  letterSpacing={-0.035}
                  color="rgba(255, 255, 255, 0.92)"
                  accentColor="#111214"
                  reveal="area"
                  reach={180}
                  softness={0.7}
                  lineStyle="solid"
                  strokeWidth={1.5}
                  specks={0}
                  selection={false}
                  labels={false}
                  draggable={false}
                  clickKick={false}
                  guides={false}
                  sweep={false}
                  intro="none"
                />
              </div>
            ) : (
              <div className="pointer-events-none">
                <Giant text="SERIES A" w="--w4" fontSize={fontSize} className="!static" />
              </div>
            )}
          </div>

          {/* Bottom Legal Bar with Atmospheric Scrim */}
          <footer className={`w-full bg-gradient-to-t from-[#E5E9ED]/95 via-[#E5E9ED]/70 to-transparent pt-10 pb-6 mt-auto relative z-20 px-8 md:px-14 ${live3(4)}`}>
            <div className="flex flex-wrap items-center justify-center gap-y-1.5 text-[11px] font-medium text-[#111214]/75">
              <span>© 2026 Xbox</span>
              {["Privacy & Cookies", "Terms of Use", "Trademarks", "Support"].map((l) => (
                <span key={l} className="flex items-center">
                  <span className="mx-3 h-[3px] w-[3px] rounded-full bg-[#111214]/35" />
                  <a href="#" onClick={(e) => e.preventDefault()} className="link-u transition-colors hover:text-[#111214]">
                    {l}
                  </a>
                </span>
              ))}
            </div>
          </footer>
        </section>

        {/* ---------- loading veil ---------- */}
        <div
          className="pointer-events-none absolute inset-0 z-50 grid place-items-center bg-[#e9edef] transition-opacity duration-1000"
          style={{ opacity: ready ? 0 : 1 }}
        >
          <div className="flex flex-col items-center gap-3 text-[#14181b]">
            <Mark size={30} />
            <span className="text-[11px] uppercase tracking-[0.2em] text-black/45">Loading Series A</span>
          </div>
        </div>
      </div>

      <ReserveDialog
        open={reserveOpen}
        count={bag}
        onClose={() => setReserveOpen(false)}
        onReserve={() => setBag((b) => b + 1)}
      />
    </>
  );
}
