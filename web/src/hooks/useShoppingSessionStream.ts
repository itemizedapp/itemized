import { useEffect, useRef, useState } from "react";
import { withBase } from "../basePath";

export interface ShoppingStreamEvent {
  type: "session_updated" | "phase_changed" | "session_closed";
  session_id: number;
  phase?: string;
  timestamp: string;
}

/**
 * Subscribes to Server-Sent Events for an active shopping session and reports
 * live connection state so callers can enable a light fallback refetch interval
 * if SSE is unavailable or buffered behind a proxy.
 */
export function useShoppingSessionStream(
  sessionId: number | null,
  enabled: boolean,
  onEvent: (event: ShoppingStreamEvent) => void
): { connected: boolean } {
  const [connected, setConnected] = useState(false);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!enabled || !sessionId || typeof EventSource === "undefined") {
      setConnected(false);
      return;
    }

    const es = new EventSource(withBase(`/api/shopping/sessions/${sessionId}/events`), {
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
    es.addEventListener("session_updated", parseAndEmit as EventListener);
    es.addEventListener("phase_changed", parseAndEmit as EventListener);
    es.addEventListener("session_closed", parseAndEmit as EventListener);

    return () => {
      setConnected(false);
      es.close();
    };
  }, [sessionId, enabled]);

  return { connected };
}
