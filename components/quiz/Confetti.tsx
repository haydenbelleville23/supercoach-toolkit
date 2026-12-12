"use client";

import { useEffect, useRef } from "react";

import { burst, CONFETTI_MS, MAX_PIXEL_RATIO, particleCount, step } from "@/lib/quiz/confetti";

type ConfettiProps = {
  colours: readonly string[];
  /** Where the burst starts, as a share of the viewport (default: centre, a third down). */
  origin?: { x: number; y: number };
  /** Called once the confetti has fallen, so the parent can remove it. */
  onDone?: () => void;
};

/**
 * A one-off confetti burst on a full-viewport canvas that never takes taps
 * (pointer-events: none). It stops after CONFETTI_MS and calls onDone; on
 * unmount it cancels its animation frame at once. The parent leaves it out
 * entirely for reduced motion.
 */
export default function Confetti({ colours, origin = { x: 0.5, y: 0.35 }, onDone }: ConfettiProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) {
      onDoneRef.current?.();
      return;
    }

    const width = window.innerWidth;
    const height = window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.scale(ratio, ratio);

    const nav = navigator as Navigator & { deviceMemory?: number };
    const particles = burst(
      particleCount({ width, cores: nav.hardwareConcurrency, memoryGb: nav.deviceMemory }),
      width * origin.x,
      height * origin.y,
      colours,
    );

    let frame = 0;
    let start: number | null = null;
    let last = 0;

    const draw = (now: number) => {
      start ??= now;
      const elapsed = now - start;
      // A long gap (tab hidden, slow frame) moves the pieces on at most 50 ms.
      step(particles, Math.min(0.05, (now - (last || now)) / 1000));
      last = now;

      ctx.clearRect(0, 0, width, height);
      // Fade out over the last third.
      ctx.globalAlpha = Math.min(1, (CONFETTI_MS - elapsed) / (CONFETTI_MS / 3));
      for (const p of particles) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.fillStyle = p.colour;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }

      if (elapsed < CONFETTI_MS) {
        frame = requestAnimationFrame(draw);
      } else {
        ctx.clearRect(0, 0, width, height);
        onDoneRef.current?.();
      }
    };
    frame = requestAnimationFrame(draw);

    return () => cancelAnimationFrame(frame);
    // One burst per mount: the colours and origin are fixed for its life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="confetti"
      className="pointer-events-none fixed inset-0 z-50 h-screen w-screen"
    />
  );
}
