"use client";
import { useEffect, useRef } from "react";

/** Runs `fn` once when `when` becomes true (safe under React's development double mount). */
export function useStartOnce(when: boolean, fn: () => void) {
  const started = useRef(false);
  useEffect(() => {
    if (!when || started.current) return;
    const t = setTimeout(() => {
      started.current = true;
      fn();
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [when]);
}
