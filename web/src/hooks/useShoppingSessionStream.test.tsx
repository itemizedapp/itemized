import { describe, it, expect, vi, beforeEach } from "vitest";

vi.hoisted(() => {
  const meta = document.createElement("meta");
  meta.setAttribute("name", "itemized-base-path");
  meta.setAttribute("content", "/itemized");
  document.head.appendChild(meta);
});

import { renderHook } from "@testing-library/react";
import { useShoppingSessionStream } from "./useShoppingSessionStream";

describe("useShoppingSessionStream base path", () => {
  const urls: string[] = [];

  beforeEach(() => {
    urls.length = 0;
    class FakeEventSource {
      constructor(url: string) {
        urls.push(url);
      }
      addEventListener() {}
      close() {}
    }
    vi.stubGlobal("EventSource", FakeEventSource);
  });

  it("connects the shopping session SSE endpoint under the deployment prefix", () => {
    renderHook(() => useShoppingSessionStream(5, true, vi.fn()));
    expect(urls).toEqual(["/itemized/api/shopping/sessions/5/events"]);
  });
});
