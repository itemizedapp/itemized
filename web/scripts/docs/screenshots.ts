import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { execFileSync, spawn } from "node:child_process";
import { type BrowserContext, type Page, chromium } from "playwright";
import { repoRoot } from "./lib";

function toDarkFileName(fileName: string): string {
  const parsed = path.parse(fileName);
  return `${parsed.name}-dark${parsed.ext}`;
}

async function captureLightAndDark(page: Page, assetsDir: string, fileName: string): Promise<void> {
  await page.waitForFunction(() => !document.documentElement.classList.contains("dark"));
  await page.screenshot({ path: path.join(assetsDir, fileName), fullPage: false });
  console.log(`Captured docs/assets/${fileName}`);

  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(() => document.documentElement.classList.contains("dark"));
  await page.waitForTimeout(250);
  const darkName = toDarkFileName(fileName);
  await page.screenshot({ path: path.join(assetsDir, darkName), fullPage: false });
  console.log(`Captured docs/assets/${darkName}`);

  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForFunction(() => !document.documentElement.classList.contains("dark"));
}

async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("Failed to allocate port"));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 30000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/up`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/up`);
}

async function attachNormalHouseholdRoutes(context: BrowserContext): Promise<void> {
  await context.route("**/api/auth/status", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as Record<string, unknown>;
    body.demo_mode = false;
    delete body.demo_reset_at;
    await route.fulfill({ response, json: body });
  });

  await context.route("**/api/notifications/config", async (route) => {
    await route.fulfill({
      status: 200,
      json: {
        enabled: true,
        vapid_public_key: "BDocsScreenshotPlaceholderKey",
        timezone: "Local",
      },
    });
  });

  await context.route("**/api/notifications/preferences", async (route) => {
    await route.fulfill({
      status: 200,
      json: {
        digest_time: "08:30",
        expiration_enabled: true,
        shopping_list_enabled: true,
        timezone: "Local",
      },
    });
  });

  await context.route("**/api/notifications/targets", async (route) => {
    await route.fulfill({
      status: 200,
      json: {
        targets: [
          {
            id: 1,
            channel: "web_push",
            label: "iPhone",
            created_at: "2026-11-20T09:00:00Z",
            last_used_at: "2026-11-28T08:30:00Z",
            last_error: null,
          },
        ],
      },
    });
  });
}

async function main() {
  const root = repoRoot();
  const assetsDir = path.join(root, "docs/assets");
  fs.mkdirSync(assetsDir, { recursive: true });

  const port = await findFreePort();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "itemized-shots-"));
  const dbPath = path.join(tmpDir, "demo.db");
  const baseUrl = `http://127.0.0.1:${port}`;

  const binPath = path.join(tmpDir, "itemized-bin");
  execFileSync("go", ["build", "-o", binPath, "./cmd/itemized"], { cwd: root, stdio: "inherit" });

  const server = spawn(binPath, [], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: dbPath,
      DEMO_MODE: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let serverLogs = "";
  server.stdout.on("data", (d) => { serverLogs += d.toString(); });
  server.stderr.on("data", (d) => { serverLogs += d.toString(); });

  try {
    await waitForHealth(baseUrl);

    const browser = await chromium.launch();
    try {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 2,
        colorScheme: "light",
        locale: "en-US",
      });
      await attachNormalHouseholdRoutes(context);
      const page = await context.newPage();

      const snap = async (url: string, fileName: string, setup?: () => Promise<void>) => {
        await page.emulateMedia({ colorScheme: "light" });
        await page.goto(`${baseUrl}${url}`, { waitUntil: "networkidle" });
        await page.waitForFunction(() => !document.documentElement.classList.contains("dark"));
        await page.waitForTimeout(350);
        if (setup) {
          await setup();
          await page.waitForTimeout(250);
        }
        await captureLightAndDark(page, assetsDir, fileName);
      };

      await snap("/", "inventory.png");
      await snap("/?status=due_soon", "due-soon.png");

      // Capture the unified Shopping workspace views:
      // 1) List organized by Store Layout, 2) In Cart (Needs details + Ready), 3) Put Away.
      const catsRes = await page.request.get(`${baseUrl}/api/categories`);
      const catsJson = (await catsRes.json()) as { categories: Array<{ id: number; name: string }> };
      const layoutRes = await page.request.post(`${baseUrl}/api/store-layouts`, {
        data: {
          name: "Neighborhood Market",
          categories: (catsJson.categories || []).map((c, idx) => ({
            category_id: c.id,
            sort_order: idx + 1,
            excluded: false,
          })),
        },
      });
      let storeIdQuery = "";
      if (layoutRes.ok()) {
        const layoutJson = (await layoutRes.json()) as { store_layout: { id: number } };
        storeIdQuery = `?store=${layoutJson.store_layout.id}`;
      }

      // Add a confirmed item and a 1-tap unreviewed item to Cart for rich screenshots.
      const shopRes = await page.request.get(`${baseUrl}/api/shopping${storeIdQuery}`);
      if (shopRes.ok()) {
        const shopJson = (await shopRes.json()) as {
          shopping: { groups: Array<{ items: Array<{ product_id: number }> }> };
        };
        const firstProduct = shopJson.shopping.groups?.[0]?.items?.[0];
        const secondProduct =
          shopJson.shopping.groups?.[0]?.items?.[1] ?? shopJson.shopping.groups?.[1]?.items?.[0];
        if (firstProduct) {
          await page.request.put(`${baseUrl}/api/shopping-list/${firstProduct.product_id}`, {
            data: { checked: true },
          });
        }
        await snap(`/shopping${storeIdQuery}`, "shopping-list.png");

        if (secondProduct) {
          await page.request.post(`${baseUrl}/api/shopping/cart`, {
            data: {
              product_id: secondProduct.product_id,
              quantity: 1,
              label_print_mode: "none",
              details_confirmed: true,
            },
          });
        }
        await snap("/shopping?tab=cart", "shopping-mode.png");

        await page.request.post(`${baseUrl}/api/shopping/cart/commit`);
        await snap("/shopping?tab=put-away", "shopping-mode-transfer.png");

        await page.request.post(`${baseUrl}/api/shopping/put-away/done`);
      } else {
        await snap("/shopping", "shopping-list.png");
        await snap("/shopping?tab=cart", "shopping-mode.png");
        await snap("/shopping?tab=put-away", "shopping-mode-transfer.png");
      }

      // Open first product detail
      await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
      const firstProductLink = page.locator('a[href^="/products/"]').first();
      const productHref = await firstProductLink.getAttribute("href");
      if (productHref) {
        await snap(productHref, "product-detail.png");
      }

      await snap("/products/new", "product-form.png");
      await snap("/locations", "locations.png");
      await snap("/categories", "categories.png");

      // Scanner drawer
      await snap("/", "scanner.png", async () => {
        await page.getByRole("button", { name: "Scan", exact: true }).first().click();
      });

      // Quick search
      await snap("/", "search.png", async () => {
        await page.getByRole("button", { name: /Quick Search/i }).first().click();
        await page.locator('input[placeholder="Search products..."]').fill("milk");
        await page.waitForTimeout(300);
      });

      // Settings panels (Account & Preferences, Notifications, Label Printing)
      await snap("/settings", "settings.png");
      await snap("/settings?tab=notifications", "settings-notifications.png");
      await snap("/settings?tab=printing", "settings-printers.png", async () => {
        const designerSection = page
          .locator("section", { has: page.getByRole("heading", { name: "Label Designer" }) })
          .first();
        const previewImg = designerSection.locator('img[alt*="label preview"]');
        await previewImg.waitFor({ state: "visible" });
        await previewImg.evaluate((el: HTMLImageElement) =>
          el.complete && el.naturalWidth > 0
            ? Promise.resolve()
            : new Promise<void>((resolve, reject) => {
                el.addEventListener("load", () => resolve(), { once: true });
                el.addEventListener("error", () => reject(new Error("Label preview image failed to load")), {
                  once: true,
                });
              }),
        );
        await designerSection.evaluate((section: HTMLElement) => {
          let scroller: HTMLElement | null = section.parentElement;
          while (scroller) {
            const style = window.getComputedStyle(scroller);
            if (/(auto|scroll)/.test(style.overflowY) && scroller.scrollHeight > scroller.clientHeight) {
              break;
            }
            scroller = scroller.parentElement;
          }
          if (scroller) {
            const scrollerRect = scroller.getBoundingClientRect();
            const sectionRect = section.getBoundingClientRect();
            scroller.scrollTop += sectionRect.top - scrollerRect.top - 24;
          } else {
            section.scrollIntoView({ block: "start" });
          }
        });
      });

      await context.close();

      // Mobile PWA viewport
      const mobileContext = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        colorScheme: "light",
        locale: "en-US",
      });
      await attachNormalHouseholdRoutes(mobileContext);
      const mobilePage = await mobileContext.newPage();
      await mobilePage.emulateMedia({ colorScheme: "light" });
      await mobilePage.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
      await mobilePage.waitForFunction(() => !document.documentElement.classList.contains("dark"));
      await mobilePage.waitForTimeout(350);
      await captureLightAndDark(mobilePage, assetsDir, "mobile-pwa.png");
      await mobileContext.close();
    } finally {
      await browser.close();
    }
  } catch (err) {
    console.error("Screenshot capture failed:", err);
    if (serverLogs) console.error("Server logs:\n", serverLogs);
    process.exitCode = 1;
  } finally {
    server.kill("SIGTERM");
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
