import { useEffect } from "react";
import Lenis from "lenis";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { store } from "../lib/store";

gsap.registerPlugin(ScrollTrigger);

// Zero-render mutable scroll velocity bus read by 3D WebGL & atmospheric loops
export const scrollMotionRef = {
  velocity: 0,
  smoothedVelocity: 0,
  progress: 0,
  direction: 0,
};

export default function SmoothScroll() {
  useEffect(() => {
    ScrollTrigger.defaults({ anticipatePin: 1 });

    const lenis = new Lenis({
      lerp: 0.068,
      wheelMultiplier: 0.88,
      touchMultiplier: 1.15,
      smoothWheel: true,
    });

    store.lenis = lenis;

    const onLenisScroll = (e: {
      velocity?: number;
      progress?: number;
      direction?: number;
    }) => {
      scrollMotionRef.velocity = e.velocity ?? 0;
      scrollMotionRef.progress = e.progress ?? 0;
      scrollMotionRef.direction = e.direction ?? 0;
      ScrollTrigger.update();
    };
    lenis.on("scroll", onLenisScroll);

    const update = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(update);
    gsap.ticker.lagSmoothing(0);

    // Pause background page scroll cleanly whenever ReserveDialog (aria-modal) is open
    let modalPaused = false;
    const syncModalLock = () => {
      const hasModal = Boolean(document.querySelector('[role="dialog"][aria-modal]'));
      if (hasModal && !modalPaused) {
        modalPaused = true;
        scrollMotionRef.velocity = 0;
        lenis.stop();
      } else if (!hasModal && modalPaused) {
        modalPaused = false;
        lenis.start();
      }
    };
    syncModalLock();
    const mo = new MutationObserver(syncModalLock);
    mo.observe(document.body, { childList: true, subtree: true });

    return () => {
      mo.disconnect();
      gsap.ticker.remove(update);
      lenis.off("scroll", onLenisScroll);
      lenis.destroy();
      store.lenis = null;
      scrollMotionRef.velocity = 0;
      scrollMotionRef.smoothedVelocity = 0;
    };
  }, []);

  return null;
}
