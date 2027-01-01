"use client";

import { useEffect } from "react";

type WakeLockSentinelLike = {
  released: boolean;
  release: () => Promise<void>;
  addEventListener: (type: "release", listener: () => void) => void;
  removeEventListener: (type: "release", listener: () => void) => void;
};

type NavigatorWithWakeLock = Navigator & {
  wakeLock?: {
    request: (type: "screen") => Promise<WakeLockSentinelLike>;
  };
};

/**
 * Keeps the phone/tablet display awake via the Screen Wake Lock API while `active` is true.
 * Automatically re-acquires the lock when returning to the tab after switching apps or unlocking.
 */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof navigator === "undefined" || typeof document === "undefined") return;
    const nav = navigator as NavigatorWithWakeLock;
    if (!nav.wakeLock?.request) return;

    let cancelled = false;
    let sentinel: WakeLockSentinelLike | null = null;

    const handleRelease = () => {
      sentinel = null;
    };

    const acquire = async () => {
      if (cancelled || document.visibilityState !== "visible" || sentinel) return;
      try {
        const lock = await nav.wakeLock!.request("screen");
        if (cancelled) {
          void lock.release().catch(() => {});
          return;
        }
        sentinel = lock;
        lock.addEventListener("release", handleRelease);
      } catch {
        // Battery saver, low power mode, or unsupported browser policy — fail silently.
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void acquire();
      }
    };

    void acquire();
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (sentinel) {
        const lock = sentinel;
        sentinel = null;
        lock.removeEventListener("release", handleRelease);
        void lock.release().catch(() => {});
      }
    };
  }, [active]);
}
