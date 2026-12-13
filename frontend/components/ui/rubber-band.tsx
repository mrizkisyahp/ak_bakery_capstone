"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";

interface RubberBandContainerProps {
  axis?: "y" | "x";
  maxPullPx?: number;
  className?: string;
  children: ReactNode;
}

/**
 * Pola "Rubber Band Past the Edge" untuk daftar konten bertumpuk atau strip gulir horizontal
 * di Admin, Superadmin, dan SPG. Memberi efek perlawanan elastis berbasis `Math.tanh`
 * saat mencapai batas ujung scroll/tarikan lalu memantul kembali dengan kurva spring.
 * Menghormati `prefers-reduced-motion` dan mereset penuh saat `pointercancel`.
 */
export function RubberBandContainer({
  axis = "y",
  maxPullPx = 22,
  className,
  children,
}: RubberBandContainerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const wheelAccumRef = useRef(0);
  const resetTimerRef = useRef<number | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [offset, setOffset] = useState(0);
  const [isReleasing, setIsReleasing] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const prefersReduced = () =>
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function scheduleSnapBack(delayMs: number) {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
      resetTimerRef.current = window.setTimeout(() => {
        wheelAccumRef.current = 0;
        setIsReleasing(true);
        setOffset(0);
      }, delayMs);
    }

    function applyResistance(rawDelta: number) {
      const damped = Math.tanh(rawDelta / 120) * maxPullPx;
      setIsReleasing(false);
      setOffset(damped);
    }

    function onWheel(event: WheelEvent) {
      if (prefersReduced() || !el) return;
      if (axis === "y") {
        const atTop = el.scrollTop <= 0;
        const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
        const pullingTop = atTop && event.deltaY < 0;
        const pullingBottom = atBottom && event.deltaY > 0;
        if (!pullingTop && !pullingBottom) return;
        wheelAccumRef.current = Math.max(
          -180,
          Math.min(180, wheelAccumRef.current - event.deltaY * 0.45),
        );
        applyResistance(wheelAccumRef.current);
        scheduleSnapBack(140);
      } else {
        const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY)
          ? event.deltaX
          : 0;
        if (delta === 0) return;
        const atStart = el.scrollLeft <= 0;
        const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
        if (!(atStart && delta < 0) && !(atEnd && delta > 0)) return;
        wheelAccumRef.current = Math.max(
          -180,
          Math.min(180, wheelAccumRef.current - delta * 0.45),
        );
        applyResistance(wheelAccumRef.current);
        scheduleSnapBack(140);
      }
    }

    function onTouchStart(event: TouchEvent) {
      if (prefersReduced() || event.touches.length !== 1) return;
      const touch = event.touches[0];
      if (!touch) return;
      touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    }

    function onTouchMove(event: TouchEvent) {
      if (prefersReduced() || !el || !touchStartRef.current) return;
      const touch = event.touches[0];
      if (!touch) return;
      if (axis === "y") {
        const deltaY = touch.clientY - touchStartRef.current.y;
        const atTop = el.scrollTop <= 0;
        const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
        if ((atTop && deltaY > 0) || (atBottom && deltaY < 0)) {
          applyResistance(deltaY * 0.6);
        }
      } else {
        const deltaX = touch.clientX - touchStartRef.current.x;
        const atStart = el.scrollLeft <= 0;
        const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
        if ((atStart && deltaX > 0) || (atEnd && deltaX < 0)) {
          applyResistance(deltaX * 0.6);
        }
      }
    }

    function onRelease() {
      touchStartRef.current = null;
      wheelAccumRef.current = 0;
      setIsReleasing(true);
      setOffset(0);
    }

    el.addEventListener("wheel", onWheel, { passive: true });
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: true });
    el.addEventListener("touchend", onRelease, { passive: true });
    el.addEventListener("touchcancel", onRelease, { passive: true });
    el.addEventListener("pointercancel", onRelease, { passive: true });

    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onRelease);
      el.removeEventListener("touchcancel", onRelease);
      el.removeEventListener("pointercancel", onRelease);
    };
  }, [axis, maxPullPx]);

  const style: CSSProperties = {
    transform:
      offset === 0
        ? undefined
        : axis === "y"
          ? `translate3d(0, ${offset.toFixed(1)}px, 0)`
          : `translate3d(${offset.toFixed(1)}px, 0, 0)`,
    transition: isReleasing
      ? "transform 340ms cubic-bezier(0.22, 1.25, 0.36, 1)"
      : "none",
  };

  return (
    <div ref={containerRef} className={cn("overscroll-contain", className)}>
      <div style={style}>{children}</div>
    </div>
  );
}
