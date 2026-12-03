import { describe, it, expect, vi, beforeEach } from "vitest";

vi.hoisted(() => {
  const meta = document.createElement("meta");
  meta.setAttribute("name", "itemized-base-path");
  meta.setAttribute("content", "/itemized");
  document.head.appendChild(meta);
});

import { renderHook } from "@testing-library/react";
import { useShoppingStream } from "./useShoppingSessionStream";

describe("useShoppingStream base path", () => {
  const urls: string[] = [];
  const registeredEvents: string[] = [];

  beforeEach(() => {
    urls.length = 0;
    registeredEvents.length = 0;
    class FakeEventSource {
      constructor(url: string) {
        urls.push(url);
      }
      addEventListener(eventName: string) {
        registeredEvents.push(eventName);
      }
      close() {}
    }
    vi.stubGlobal("EventSource", FakeEventSource);
  });

  it("connects the household shopping SSE endpoint under the deployment prefix", () => {
    renderHook(() => useShoppingStream(true, vi.fn()));
    expect(urls).toEqual(["/itemized/api/shopping/events"]);
    expect(registeredEvents).toEqual(
      expect.arrayContaining([
        "shopping_updated",
        "cart_updated",
        "cart_committed",
        "put_away_updated",
        "store_layouts_updated",
      ])
    );
  });
});
