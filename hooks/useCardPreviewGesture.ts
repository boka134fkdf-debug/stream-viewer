"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { claimCardPreview, releaseCardPreview, subscribeCardPreview } from "../components/CardLivePreview";

const TOUCH_HOLD_MS = 320;
const HOVER_INTENT_MS = 260;
const SCROLL_CANCEL_PX = 10;

/**
 * Coordinates mobile touch-and-hold (long-press without scroll conflict) and desktop hover-intent
 * live scene previews, ensuring only one card streams at a time and auto-stopping when scrolled offscreen.
 */
export function useCardPreviewGesture(cardId: string, cardRef: RefObject<HTMLElement | null>) {
  const [previewing, setPreviewing] = useState(false);
  const [holding, setHolding] = useState(false);
  const [note, setNote] = useState("");

  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    holdTimerRef.current = null;
    hoverTimerRef.current = null;
    setHolding(false);
  }, []);

  const startPreview = useCallback(() => {
    clearTimers();
    setNote("");
    claimCardPreview(cardId);
    setPreviewing(true);
  }, [cardId, clearTimers]);

  const stopPreview = useCallback(() => {
    clearTimers();
    setPreviewing(false);
    setNote("");
    releaseCardPreview(cardId);
  }, [cardId, clearTimers]);

  // Automatically stop when another card claims the live preview slot.
  useEffect(() => {
    return subscribeCardPreview((activeId) => {
      if (activeId !== cardId) {
        setPreviewing(false);
        setNote("");
      }
    });
  }, [cardId]);

  // Stop streaming automatically if the user scrolls this card out of view.
  useEffect(() => {
    if (!previewing) return;
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0] && entries[0].intersectionRatio < 0.25) {
          stopPreview();
        }
      },
      { threshold: [0, 0.25] }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [previewing, cardRef, stopPreview]);

  useEffect(() => {
    return () => {
      clearTimers();
      releaseCardPreview(cardId);
    };
  }, [cardId, clearTimers]);

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType === "mouse") return;
      if ((e.target as HTMLElement | null)?.closest("button[data-card-action]")) return;
      startPosRef.current = { x: e.clientX, y: e.clientY };
      suppressClickRef.current = false;
      setHolding(true);
      holdTimerRef.current = setTimeout(() => {
        suppressClickRef.current = true;
        setHolding(false);
        try {
          navigator.vibrate?.(12);
        } catch {}
        startPreview();
      }, TOUCH_HOLD_MS);
    },
    [startPreview]
  );

  const onPointerMove = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (!startPosRef.current || !holdTimerRef.current) return;
      const dx = e.clientX - startPosRef.current.x;
      const dy = e.clientY - startPosRef.current.y;
      if (Math.hypot(dx, dy) > SCROLL_CANCEL_PX) {
        clearTimers();
        startPosRef.current = null;
      }
    },
    [clearTimers]
  );

  const onPointerEnd = useCallback(() => {
    clearTimers();
    startPosRef.current = null;
  }, [clearTimers]);

  const onPointerEnter = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType !== "mouse") return;
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = setTimeout(() => {
        startPreview();
      }, HOVER_INTENT_MS);
    },
    [startPreview]
  );

  const onPointerLeave = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType !== "mouse") return;
      stopPreview();
    },
    [stopPreview]
  );

  const onContextMenu = useCallback((e: MouseEvent<HTMLElement>) => {
    // Prevent iOS/Android native long-press image sheet from interrupting touch-hold preview.
    if (holding || previewing || suppressClickRef.current) {
      e.preventDefault();
    }
  }, [holding, previewing]);

  /** Wrap the card's primary click handler so lifting a touch-hold doesn't accidentally navigate. */
  const shouldIgnoreClick = useCallback(() => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return true;
    }
    return false;
  }, []);

  const handleUnavailable = useCallback((reason: string) => {
    setNote(reason);
  }, []);

  return {
    previewing,
    holding,
    note,
    startPreview,
    stopPreview,
    shouldIgnoreClick,
    handleUnavailable,
    gestureProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
      onPointerEnter,
      onPointerLeave,
      onContextMenu,
    },
  };
}
