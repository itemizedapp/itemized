import { useEffect, useRef, useState } from "react";
import { withBase } from "../basePath";

export interface ShoppingStreamEvent {
  type:
    | "shopping_updated"
    | "cart_updated"
    | "cart_committed"
    | "put_away_updated"
    | "store_layouts_updated";
  timestamp: string;
}

/**
 * Subscribes to Server-Sent Events for the household-wide shopping workspace
 * and reports live connection state so callers can enable a light fallback
 * refetch interval if SSE is unavailable or buffered behind a proxy.
 */
export function useShoppingStream(
  enabled: boolean,
  onEvent: (event: ShoppingStreamEvent) => void
): { connected: boolean } {
  const [connected, setConnected] = useState(false);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!enabled || typeof EventSource === "undefined") {
      setConnected(false);
      return;
    }

    const es = new EventSource(withBase("/api/shopping/events"), {
      withCredentials: true,
    });

    const handleOpen = () => setConnected(true);
    const handleError = () => setConnected(false);

    const parseAndEmit = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data) as ShoppingStreamEvent;
        onEventRef.current(parsed);
      } catch {
        // Ignore malformed event payloads; next refetch will sync state.
      }
    };

    es.addEventListener("open", handleOpen);
    es.addEventListener("error", handleError);
    es.addEventListener("shopping_updated", parseAndEmit as EventListener);
    es.addEventListener("cart_updated", parseAndEmit as EventListener);
    es.addEventListener("cart_committed", parseAndEmit as EventListener);
    es.addEventListener("put_away_updated", parseAndEmit as EventListener);
    es.addEventListener("store_layouts_updated", parseAndEmit as EventListener);

    return () => {
      setConnected(false);
      es.close();
    };
  }, [enabled]);

  return { connected };
}
