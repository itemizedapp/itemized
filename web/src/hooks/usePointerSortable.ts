import React, { useCallback, useEffect, useRef, useState } from "react";

export type RowDropIndicator = "before" | "after" | "none";

export interface UsePointerSortableOptions {
  itemCount: number;
  disabled?: boolean;
  onReorder: (fromIndex: number, toIndex: number) => void;
  activationDistancePx?: number;
  autoScrollEdgePx?: number;
  autoScrollMaxSpeedPx?: number;
}

export interface HandleProps {
  type: "button";
  disabled: boolean;
  "aria-label": string;
  "data-drag-handle": "true";
  style: React.CSSProperties;
  onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
}

export interface UsePointerSortableResult {
  activeIndex: number | null;
  dropIndex: number | null;
  isDragging: boolean;
  setItemRef: (index: number) => (el: HTMLElement | null) => void;
  getHandleProps: (index: number, label: string) => HandleProps;
  getRowIndicator: (index: number) => RowDropIndicator;
}

export function arrayMove<T>(items: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    fromIndex >= items.length ||
    toIndex < 0 ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return items.slice();
  }
  const copy = items.slice();
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

function findNearestScrollParent(el: HTMLElement | null): HTMLElement | null {
  let current = el?.parentElement ?? null;
  while (current && current !== document.body && current !== document.documentElement) {
    const style = window.getComputedStyle(current);
    const overflowY = style.overflowY;
    if (
      (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") &&
      current.scrollHeight > current.clientHeight
    ) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

interface DragSession {
  pointerId: number;
  fromIndex: number;
  startY: number;
  lastY: number;
  activated: boolean;
  dropIndex: number;
  handleEl: HTMLButtonElement;
  scrollParent: HTMLElement | null;
  rafId: number | null;
}

export function usePointerSortable({
  itemCount,
  disabled = false,
  onReorder,
  activationDistancePx = 4,
  autoScrollEdgePx = 48,
  autoScrollMaxSpeedPx = 14,
}: UsePointerSortableOptions): UsePointerSortableResult {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const sessionRef = useRef<DragSession | null>(null);
  const itemCountRef = useRef(itemCount);
  const disabledRef = useRef(disabled);
  const onReorderRef = useRef(onReorder);
  const activationRef = useRef(activationDistancePx);
  const edgePxRef = useRef(autoScrollEdgePx);
  const maxSpeedRef = useRef(autoScrollMaxSpeedPx);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  itemCountRef.current = itemCount;
  disabledRef.current = disabled;
  onReorderRef.current = onReorder;
  activationRef.current = activationDistancePx;
  edgePxRef.current = autoScrollEdgePx;
  maxSpeedRef.current = autoScrollMaxSpeedPx;

  useEffect(() => {
    itemRefs.current.length = itemCount;
  }, [itemCount]);

  const computeDropIndex = useCallback((clientY: number): number => {
    const count = itemCountRef.current;
    for (let i = 0; i < count; i++) {
      const el = itemRefs.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) {
        return i;
      }
    }
    return count;
  }, []);

  const endSession = useCallback((shouldCommit: boolean) => {
    const session = sessionRef.current;
    if (!session) return;
    sessionRef.current = null;

    if (session.rafId !== null) {
      window.cancelAnimationFrame(session.rafId);
      session.rafId = null;
    }

    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = null;
    }

    try {
      if (session.handleEl.hasPointerCapture?.(session.pointerId)) {
        session.handleEl.releasePointerCapture(session.pointerId);
      }
    } catch {
      // Ignore release errors (e.g., detached element or Safari quirks).
    }

    const { activated, fromIndex, dropIndex: finalDropIndex } = session;
    setActiveIndex(null);
    setDropIndex(null);

    if (shouldCommit && activated) {
      const targetIndex = finalDropIndex > fromIndex ? finalDropIndex - 1 : finalDropIndex;
      if (targetIndex !== fromIndex && targetIndex >= 0 && targetIndex < itemCountRef.current) {
        onReorderRef.current(fromIndex, targetIndex);
      }
    }
  }, []);

  const updateDropPosition = useCallback(
    (clientY: number) => {
      const session = sessionRef.current;
      if (!session) return;
      const nextDrop = computeDropIndex(clientY);
      if (nextDrop !== session.dropIndex) {
        session.dropIndex = nextDrop;
        setDropIndex(nextDrop);
      }
    },
    [computeDropIndex]
  );

  const stepAutoScroll = useCallback(() => {
    const session = sessionRef.current;
    if (!session || !session.activated) return;

    const edge = edgePxRef.current;
    const maxSpeed = maxSpeedRef.current;
    const pointerY = session.lastY;
    const container = session.scrollParent;

    let delta = 0;
    if (container) {
      const rect = container.getBoundingClientRect();
      if (pointerY < rect.top + edge) {
        const ratio = Math.min(1, Math.max(0, (rect.top + edge - pointerY) / edge));
        delta = -Math.ceil(ratio * maxSpeed);
      } else if (pointerY > rect.bottom - edge) {
        const ratio = Math.min(1, Math.max(0, (pointerY - (rect.bottom - edge)) / edge));
        delta = Math.ceil(ratio * maxSpeed);
      }
      if (delta !== 0) {
        const prev = container.scrollTop;
        container.scrollTop = prev + delta;
        if (container.scrollTop !== prev) {
          updateDropPosition(pointerY);
        }
      }
    } else {
      const vh = window.innerHeight;
      if (pointerY < edge) {
        const ratio = Math.min(1, Math.max(0, (edge - pointerY) / edge));
        delta = -Math.ceil(ratio * maxSpeed);
      } else if (pointerY > vh - edge) {
        const ratio = Math.min(1, Math.max(0, (pointerY - (vh - edge)) / edge));
        delta = Math.ceil(ratio * maxSpeed);
      }
      if (delta !== 0) {
        const prev = window.scrollY;
        window.scrollBy(0, delta);
        if (window.scrollY !== prev) {
          updateDropPosition(pointerY);
        }
      }
    }

    if (delta !== 0 && sessionRef.current === session) {
      session.rafId = window.requestAnimationFrame(stepAutoScroll);
    } else if (sessionRef.current === session) {
      session.rafId = null;
    }
  }, [updateDropPosition]);

  const ensureAutoScroll = useCallback(() => {
    const session = sessionRef.current;
    if (!session || !session.activated || session.rafId !== null) return;
    session.rafId = window.requestAnimationFrame(stepAutoScroll);
  }, [stepAutoScroll]);

  useEffect(() => {
    return () => {
      endSession(false);
    };
  }, [endSession]);

  useEffect(() => {
    if (disabled && sessionRef.current) {
      endSession(false);
    }
  }, [disabled, endSession]);

  const setItemRef = useCallback(
    (index: number) => (el: HTMLElement | null) => {
      itemRefs.current[index] = el;
    },
    []
  );

  const getHandleProps = useCallback(
    (index: number, label: string): HandleProps => ({
      type: "button",
      disabled: Boolean(disabled || itemCount <= 1),
      "aria-label": label,
      "data-drag-handle": "true",
      style: { touchAction: "none" },
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
        if (disabledRef.current || itemCountRef.current <= 1) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;

        // Clear any stray prior session before starting a new one.
        if (sessionRef.current) {
          endSession(false);
        }

        e.preventDefault();

        const handleEl = e.currentTarget;
        try {
          handleEl.setPointerCapture?.(e.pointerId);
        } catch {
          // Ignore capture errors on browsers/tests that disallow synthetic capture.
        }

        const scrollParent = findNearestScrollParent(itemRefs.current[index] ?? handleEl);
        const session: DragSession = {
          pointerId: e.pointerId,
          fromIndex: index,
          startY: e.clientY,
          lastY: e.clientY,
          activated: false,
          dropIndex: index,
          handleEl,
          scrollParent,
          rafId: null,
        };
        sessionRef.current = session;

        const onPointerMove = (moveEvent: PointerEvent) => {
          const cur = sessionRef.current;
          if (!cur || moveEvent.pointerId !== cur.pointerId) return;
          cur.lastY = moveEvent.clientY;

          if (!cur.activated) {
            if (Math.abs(moveEvent.clientY - cur.startY) < activationRef.current) {
              return;
            }
            cur.activated = true;
            cur.dropIndex = computeDropIndex(moveEvent.clientY);
            setActiveIndex(cur.fromIndex);
            setDropIndex(cur.dropIndex);
          } else {
            updateDropPosition(moveEvent.clientY);
          }

          if (cur.activated) {
            moveEvent.preventDefault();
            ensureAutoScroll();
          }
        };

        const onPointerUp = (upEvent: PointerEvent) => {
          const cur = sessionRef.current;
          if (!cur || upEvent.pointerId !== cur.pointerId) return;
          endSession(true);
        };

        const onPointerCancel = (cancelEvent: PointerEvent) => {
          const cur = sessionRef.current;
          if (!cur || cancelEvent.pointerId !== cur.pointerId) return;
          endSession(false);
        };

        const onKeyDown = (keyEvent: KeyboardEvent) => {
          if (keyEvent.key === "Escape" && sessionRef.current) {
            keyEvent.preventDefault();
            keyEvent.stopPropagation();
            endSession(false);
          }
        };

        window.addEventListener("pointermove", onPointerMove, { passive: false });
        window.addEventListener("pointerup", onPointerUp);
        window.addEventListener("pointercancel", onPointerCancel);
        window.addEventListener("keydown", onKeyDown, true);

        cleanupListenersRef.current = () => {
          window.removeEventListener("pointermove", onPointerMove);
          window.removeEventListener("pointerup", onPointerUp);
          window.removeEventListener("pointercancel", onPointerCancel);
          window.removeEventListener("keydown", onKeyDown, true);
        };
      },
    }),
    [computeDropIndex, disabled, endSession, ensureAutoScroll, itemCount, updateDropPosition]
  );

  const getRowIndicator = useCallback(
    (index: number): RowDropIndicator => {
      if (activeIndex === null || dropIndex === null) return "none";
      if (dropIndex === activeIndex || dropIndex === activeIndex + 1) return "none";
      if (dropIndex < itemCount && index === dropIndex) return "before";
      if (dropIndex === itemCount && index === itemCount - 1) return "after";
      return "none";
    },
    [activeIndex, dropIndex, itemCount]
  );

  return {
    activeIndex,
    dropIndex,
    isDragging: activeIndex !== null,
    setItemRef,
    getHandleProps,
    getRowIndicator,
  };
}
