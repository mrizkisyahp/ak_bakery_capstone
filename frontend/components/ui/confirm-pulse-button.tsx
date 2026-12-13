"use client";

import {
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type MouseEvent,
} from "react";
import { cn } from "@/lib/cn";

interface ConfirmPulseButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  pulseTone?: "primary" | "danger" | "secondary" | "warning";
}

const PULSE_COLOR_VAR: Record<
  NonNullable<ConfirmPulseButtonProps["pulseTone"]>,
  string
> = {
  primary: "var(--color-maroon)",
  danger: "var(--color-crimson)",
  secondary: "var(--color-teal)",
  warning: "var(--color-gold)",
};

/**
 * Pola "Pulse to Confirm": tombol konfirmasi dengan gelombang cincin taktil
 * satu kali (non-looping, 440ms) saat ditekan, menjaga ukuran luar tombol tetap stabil
 * sesuai aturan Component Stability dan memberi konfirmasi instan (< 100ms).
 */
export function ConfirmPulseButton({
  pulseTone = "primary",
  className,
  style,
  onClick,
  children,
  ...props
}: ConfirmPulseButtonProps) {
  const [pulsing, setPulsing] = useState(false);
  const timerRef = useRef<number | null>(null);

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    setPulsing(false);
    requestAnimationFrame(() => {
      setPulsing(true);
      timerRef.current = window.setTimeout(() => setPulsing(false), 460);
    });
    onClick?.(event);
  }

  return (
    <button
      {...props}
      onClick={handleClick}
      style={
        {
          "--pulse-color": PULSE_COLOR_VAR[pulseTone],
          ...style,
        } as CSSProperties
      }
      className={cn(pulsing && "confirm-pulse-active", className)}
    >
      {children}
    </button>
  );
}
