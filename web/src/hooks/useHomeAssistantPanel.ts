import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";

interface HomeAssistantPropertiesMessage {
  type?: string;
  darkMode?: unknown;
  themes?: {
    darkMode?: unknown;
  };
  route?: {
    prefix?: string;
    path?: string | null;
  };
}

/**
 * Returns a safe in-app path from a Home Assistant panel message, or null when
 * the value could escape the app or contains control characters.
 */
export function sanitizeHomeAssistantPath(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0) return null;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return null;
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
  return raw;
}

/**
 * Extracts an optional boolean dark-mode flag from a Home Assistant properties
 * payload, supporting both top-level `darkMode` and `themes.darkMode`.
 */
export function extractHomeAssistantDarkMode(data: HomeAssistantPropertiesMessage | null): boolean | null {
  if (!data) return null;
  if (typeof data.darkMode === "boolean") return data.darkMode;
  if (data.themes && typeof data.themes.darkMode === "boolean") return data.themes.darkMode;
  return null;
}

/**
 * Subscribes to Home Assistant app-panel route and theme updates and mirrors
 * them into React Router and ThemeContext. Only messages from the parent window
 * and same origin are accepted; the subscription is removed on unmount.
 */
export function useHomeAssistantPanel(
  active: boolean,
  onDarkModeChange?: (dark: boolean | null) => void
): void {
  const navigate = useNavigate();
  const location = useLocation();
  const navigateRef = useRef(navigate);
  const pathnameRef = useRef(location.pathname);
  const lastHostRouteRef = useRef<string | null>(null);
  const darkCallbackRef = useRef(onDarkModeChange);

  useEffect(() => {
    navigateRef.current = navigate;
  }, [navigate]);

  useEffect(() => {
    pathnameRef.current = location.pathname;
  }, [location.pathname]);

  useEffect(() => {
    darkCallbackRef.current = onDarkModeChange;
  }, [onDarkModeChange]);

  useEffect(() => {
    if (!active || typeof window === "undefined" || window.parent === window) {
      lastHostRouteRef.current = null;
      darkCallbackRef.current?.(null);
      return;
    }

    const parent = window.parent;
    const subscribe = { type: "home-assistant/subscribe-properties" };
    const unsubscribe = { type: "home-assistant/unsubscribe-properties" };

    const handleMessage = (event: MessageEvent) => {
      if (event.source !== parent || event.origin !== window.location.origin) return;
      const data = event.data as HomeAssistantPropertiesMessage | null;
      if (!data || data.type !== "home-assistant/properties") return;
      const dark = extractHomeAssistantDarkMode(data);
      if (dark !== null) {
        darkCallbackRef.current?.(dark);
      }
      if (data.route !== undefined) {
        const rawPath = data.route?.path;
        if (rawPath === "" || rawPath === null) {
          lastHostRouteRef.current = null;
          return;
        }
        const path = sanitizeHomeAssistantPath(rawPath);
        if (path && path !== lastHostRouteRef.current) {
          lastHostRouteRef.current = path;
          if (path !== pathnameRef.current) {
            navigateRef.current(path);
          }
        }
      }
    };

    window.addEventListener("message", handleMessage);
    parent.postMessage(subscribe, window.location.origin);

    return () => {
      window.removeEventListener("message", handleMessage);
      parent.postMessage(unsubscribe, window.location.origin);
      lastHostRouteRef.current = null;
      darkCallbackRef.current?.(null);
    };
  }, [active]);
}
