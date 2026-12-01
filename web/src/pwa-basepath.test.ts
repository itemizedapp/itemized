import { describe, it, expect } from "vitest";

interface NodeFs {
  readFileSync(path: string, encoding: string): string;
}

interface NodePath {
  resolve(...segments: string[]): string;
}

const fsSpecifier = "node:fs";
const pathSpecifier = "node:path";

async function readWebFile(relativePath: string): Promise<string> {
  const [{ readFileSync }, { resolve }] = (await Promise.all([
    import(/* @vite-ignore */ fsSpecifier),
    import(/* @vite-ignore */ pathSpecifier),
  ])) as [NodeFs, NodePath];
  const cwd = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? ".";
  return readFileSync(resolve(cwd, relativePath), "utf8");
}

describe("portable PWA manifest", () => {
  it("resolves manifest-relative start_url, scope, and icons at every prefix", async () => {
    const manifest = JSON.parse(await readWebFile("public/manifest.json")) as {
      start_url: string;
      scope: string;
      icons: Array<{ src: string }>;
    };

    const prefixes = [
      "https://home.example.test/",
      "https://home.example.test/itemized/",
      "https://home.example.test/api/hassio_ingress/token/",
    ];

    for (const prefix of prefixes) {
      const manifestUrl = `${prefix}manifest.json`;
      expect(new URL(manifest.start_url, manifestUrl).href).toBe(prefix);
      expect(new URL(manifest.scope, manifestUrl).href).toBe(prefix);
      expect(new URL(manifest.icons[0].src, manifestUrl).href).toBe(`${prefix}icon-192.png`);
    }
  });
});

type PushListener = (event: unknown) => void;
type ClickListener = (event: unknown) => void;

interface WorkerHarness {
  push: PushListener;
  click: ClickListener;
  shown: Array<Record<string, unknown>>;
  opened: string[];
}

function loadWorker(scope: string, code: string): WorkerHarness {
  const shown: Array<Record<string, unknown>> = [];
  const opened: string[] = [];
  const listeners: Record<string, (event: unknown) => void> = {};

  const self = {
    registration: {
      scope,
      showNotification: async (title: string, options: Record<string, unknown>) => {
        shown.push({ title, ...options });
      },
    },
    addEventListener: (name: string, fn: (event: unknown) => void) => {
      listeners[name] = fn;
    },
    clients: {
      matchAll: async () => [],
      openWindow: async (url: string) => {
        opened.push(url);
      },
    },
  };

  // eslint-disable-next-line no-new-func
  new Function("self", code)(self);
  return {
    push: listeners.push,
    click: listeners.notificationclick,
    shown,
    opened,
  };
}

describe("Service Worker runtime scope", () => {
  it("resolves notification icons and click targets against the registration scope", async () => {
    const code = await readWebFile("public/sw.js");
    const scopes = [
      "https://home.example.test/",
      "https://home.example.test/itemized/",
      "https://home.example.test/api/hassio_ingress/token/",
    ];

    for (const scope of scopes) {
      const worker = loadWorker(scope, code);
      const waits: Array<Promise<unknown>> = [];

      worker.push({
        data: {
          json: () => ({ title: "Due soon", body: "Milk", url: "/?status=due_soon", tag: "t" }),
        },
        waitUntil: (promise: Promise<unknown>) => waits.push(promise),
      });
      await Promise.all(waits);

      expect(worker.shown).toHaveLength(1);
      expect(worker.shown[0].icon).toBe(`${scope}icon-192.png`);
      expect(worker.shown[0].badge).toBe(`${scope}icon-192.png`);
      expect((worker.shown[0].data as { url: string }).url).toBe(`${scope}?status=due_soon`);

      const clickWaits: Array<Promise<unknown>> = [];
      worker.click({
        notification: { close: () => {}, data: { url: "/settings" } },
        waitUntil: (promise: Promise<unknown>) => clickWaits.push(promise),
      });
      await Promise.all(clickWaits);

      expect(worker.opened).toEqual([`${scope}settings`]);
    }
  });
});
