import { useCallback, useSyncExternalStore } from "react";

function everySecond(tick: () => void) {
  const timer = setInterval(tick, 1000);
  return () => clearInterval(timer);
}

/**
 * Whole seconds left until a moment. It compares clock times, so a phone that slept shows the right number, and reads the
 * clock at every render, so a countdown never starts a second too high.
 */
export function useCountdown(until: number): number {
  const left = useCallback(() => Math.max(0, Math.ceil((until - Date.now()) / 1000)), [until]);
  return useSyncExternalStore(everySecond, left, left);
}

/** 65 → "1:05" */
export function formatCountdown(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
