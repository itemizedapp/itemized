import { describe, expect, it } from "vitest";
import {
  constantTimeEqual,
  handleRequest,
  hashInstanceForMonth,
  parseCheckinHeaders,
  validateReleasePayload,
  type Env,
} from "./index";

interface CheckinRow {
  day: string;
  month: string;
  instance_hash: string;
  version: string;
  os: string;
  arch: string;
  install_method: string;
}

interface ReleaseRow {
  version: string;
  tag: string;
  release_url: string;
  published_at: string;
  updated_at: string;
}

function createMockD1() {
  let release: ReleaseRow | null = null;
  const checkins = new Map<string, CheckinRow>();

  const latestPerHash = (month: string): CheckinRow[] => {
    const byHash = new Map<string, CheckinRow>();
    for (const row of checkins.values()) {
      if (row.month !== month) continue;
      const cur = byHash.get(row.instance_hash);
      if (!cur || row.day > cur.day) {
        byHash.set(row.instance_hash, row);
      }
    }
    return Array.from(byHash.values());
  };

  const countColumn = (rows: CheckinRow[], col: "version" | "install_method" | "os" | "arch") => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const val = row[col];
      counts.set(val, (counts.get(val) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  };

  const db = {
    prepare(sql: string) {
      const normalized = sql.replace(/\s+/g, " ").trim();
      return {
        bind(...params: unknown[]) {
          return {
            async first<T>() {
              if (normalized.includes("FROM release_metadata WHERE id = 1")) {
                return (release
                  ? {
                      version: release.version,
                      tag: release.tag,
                      release_url: release.release_url,
                      published_at: release.published_at,
                    }
                  : null) as T | null;
              }
              if (normalized.includes("COUNT(*) AS count FROM checkins WHERE day = ?")) {
                const day = String(params[0]);
                let count = 0;
                for (const row of checkins.values()) {
                  if (row.day === day) count++;
                }
                return { count } as T;
              }
              if (normalized.includes("COUNT(DISTINCT instance_hash) AS count FROM checkins WHERE month = ?")) {
                const month = String(params[0]);
                const seen = new Set<string>();
                for (const row of checkins.values()) {
                  if (row.month === month) seen.add(row.instance_hash);
                }
                return { count: seen.size } as T;
              }
              throw new Error(`Unhandled first SQL: ${normalized}`);
            },
            async all<T>() {
              const month = String(params[0]);
              const rows = latestPerHash(month);
              if (normalized.includes("c.version AS key")) {
                return { results: countColumn(rows, "version") as T[] };
              }
              if (normalized.includes("c.install_method AS key")) {
                return { results: countColumn(rows, "install_method") as T[] };
              }
              if (normalized.includes("c.os AS key")) {
                return { results: countColumn(rows, "os") as T[] };
              }
              if (normalized.includes("c.arch AS key")) {
                return { results: countColumn(rows, "arch") as T[] };
              }
              throw new Error(`Unhandled all SQL: ${normalized}`);
            },
            async run() {
              if (normalized.startsWith("INSERT INTO release_metadata")) {
                release = {
                  version: String(params[0]),
                  tag: String(params[1]),
                  release_url: String(params[2]),
                  published_at: String(params[3]),
                  updated_at: String(params[4]),
                };
                return { success: true };
              }
              if (normalized.startsWith("INSERT INTO checkins")) {
                const row: CheckinRow = {
                  day: String(params[0]),
                  month: String(params[1]),
                  instance_hash: String(params[2]),
                  version: String(params[3]),
                  os: String(params[4]),
                  arch: String(params[5]),
                  install_method: String(params[6]),
                };
                checkins.set(`${row.day}:${row.instance_hash}`, row);
                return { success: true };
              }
              throw new Error(`Unhandled run SQL: ${normalized}`);
            },
          };
        },
        async first<T>() {
          return this.bind().first<T>();
        },
      };
    },
  };

  return {
    db: db as unknown as D1Database,
    checkins,
    getRelease: () => release,
  };
}

function createMockCtx() {
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(p: Promise<unknown>) {
      pending.push(p);
    },
    passThroughOnException() {},
  } as unknown as ExecutionContext;
  return {
    ctx,
    flush: async () => {
      await Promise.all(pending);
    },
  };
}

describe("itemized-updates worker", () => {
  const UUID_1 = "11111111-1111-4111-8111-111111111111";
  const UUID_2 = "22222222-2222-4222-9222-222222222222";
  const SALT = "test-secret-salt";
  const PUBLISH_TOKEN = "test-publish-token";

  it("validates headers strictly and rejects dev/invalid values", () => {
    const valid = new Headers({
      "X-Itemized-Instance-Id": UUID_1,
      "X-Itemized-Version": "1.17.0",
      "X-Itemized-OS": "linux",
      "X-Itemized-Arch": "arm64",
      "X-Itemized-Install-Method": "docker",
    });
    expect(parseCheckinHeaders(valid)).toEqual({
      instanceId: UUID_1,
      version: "1.17.0",
      os: "linux",
      arch: "arm64",
      installMethod: "docker",
    });

    const badUUID = new Headers(valid);
    badUUID.set("X-Itemized-Instance-Id", "not-a-uuid");
    expect(parseCheckinHeaders(badUUID)).toBeNull();

    const devVer = new Headers(valid);
    devVer.set("X-Itemized-Version", "dev");
    expect(parseCheckinHeaders(devVer)).toBeNull();

    const badMethod = new Headers(valid);
    badMethod.set("X-Itemized-Install-Method", "helm");
    expect(parseCheckinHeaders(badMethod)).toBeNull();
  });

  it("produces unlinkable hashes across months and constant-time token equality", async () => {
    const decHash = await hashInstanceForMonth(UUID_1, "2026-12", SALT);
    const janHash = await hashInstanceForMonth(UUID_1, "2027-01", SALT);
    expect(decHash).toMatch(/^[0-9a-f]{64}$/);
    expect(janHash).toMatch(/^[0-9a-f]{64}$/);
    expect(decHash).not.toBe(janHash);
    expect(decHash).not.toContain(UUID_1);
    expect(constantTimeEqual("abc123", "abc123")).toBe(true);
    expect(constantTimeEqual("abc123", "abc124")).toBe(false);
    expect(constantTimeEqual("abc", "abcdef")).toBe(false);
  });

  it("rejects unauthorized and prerelease PUT /internal/release payloads", async () => {
    const mock = createMockD1();
    const env: Env = { DB: mock.db, SECRET_SALT: SALT, RELEASE_PUBLISH_TOKEN: PUBLISH_TOKEN };
    const { ctx } = createMockCtx();

    // Missing token -> 401
    let res = await handleRequest(
      new Request("https://updates.itemizedapp.com/internal/release", {
        method: "PUT",
        body: JSON.stringify({}),
      }),
      env,
      ctx
    );
    expect(res.status).toBe(401);

    // Prerelease -> 422
    res = await handleRequest(
      new Request("https://updates.itemizedapp.com/internal/release", {
        method: "PUT",
        headers: { Authorization: `Bearer ${PUBLISH_TOKEN}` },
        body: JSON.stringify({
          version: "1.19.0-rc.1",
          tag: "v1.19.0-rc.1",
          release_url: "https://github.com/itemizedapp/itemized/releases/tag/v1.19.0-rc.1",
          published_at: "2026-12-19T12:00:00Z",
        }),
      }),
      env,
      ctx
    );
    expect(res.status).toBe(422);
    expect(mock.getRelease()).toBeNull();

    // Non-HTTPS release URL -> 422
    expect(
      validateReleasePayload({
        version: "1.18.0",
        tag: "v1.18.0",
        release_url: "http://example.com/release",
        published_at: "2026-12-19T12:00:00Z",
      }).error
    ).toBeDefined();

    // Valid stable release -> 200
    res = await handleRequest(
      new Request("https://updates.itemizedapp.com/internal/release", {
        method: "PUT",
        headers: { Authorization: `Bearer ${PUBLISH_TOKEN}` },
        body: JSON.stringify({
          version: "1.18.0",
          tag: "v1.18.0",
          release_url: "https://github.com/itemizedapp/itemized/releases/tag/v1.18.0",
          published_at: "2026-12-19T12:00:00Z",
        }),
      }),
      env,
      ctx
    );
    expect(res.status).toBe(200);
    expect(mock.getRelease()?.version).toBe("1.18.0");
  });

  it("serves GET /latest.json without headers, deduplicates same-day check-ins, and aggregates /stats", async () => {
    const mock = createMockD1();
    const env: Env = { DB: mock.db, SECRET_SALT: SALT, RELEASE_PUBLISH_TOKEN: PUBLISH_TOKEN };

    const initCtx = createMockCtx();
    await handleRequest(
      new Request("https://updates.itemizedapp.com/internal/release", {
        method: "PUT",
        headers: { Authorization: `Bearer ${PUBLISH_TOKEN}` },
        body: JSON.stringify({
          version: "1.18.0",
          tag: "v1.18.0",
          release_url: "https://github.com/itemizedapp/itemized/releases/tag/v1.18.0",
          published_at: "2026-12-19T12:00:00Z",
        }),
      }),
      env,
      initCtx.ctx
    );

    // Request with no headers still serves latest.json and writes no check-in.
    const anonCtx = createMockCtx();
    const anonRes = await handleRequest(
      new Request("https://updates.itemizedapp.com/latest.json"),
      env,
      anonCtx.ctx,
      new Date("2026-12-19T12:00:00Z")
    );
    await anonCtx.flush();
    expect(anonRes.status).toBe(200);
    expect(anonRes.headers.get("Cache-Control")).toBe("no-store");
    expect(await anonRes.json()).toMatchObject({ version: "1.18.0", tag: "v1.18.0" });
    expect(mock.checkins.size).toBe(0);

    // Instance 1 checks in twice on day 1 (upgrading from 1.17.0 to 1.18.0) -> single row.
    const day1 = new Date("2026-12-18T10:00:00Z");
    const c1 = createMockCtx();
    await handleRequest(
      new Request("https://updates.itemizedapp.com/latest.json", {
        headers: {
          "X-Itemized-Instance-Id": UUID_1,
          "X-Itemized-Version": "1.17.0",
          "X-Itemized-OS": "linux",
          "X-Itemized-Arch": "amd64",
          "X-Itemized-Install-Method": "docker",
          "CF-Connecting-IP": "203.0.113.42",
        },
      }),
      env,
      c1.ctx,
      day1
    );
    await handleRequest(
      new Request("https://updates.itemizedapp.com/latest.json", {
        headers: {
          "X-Itemized-Instance-Id": UUID_1,
          "X-Itemized-Version": "1.18.0",
          "X-Itemized-OS": "linux",
          "X-Itemized-Arch": "amd64",
          "X-Itemized-Install-Method": "docker",
        },
      }),
      env,
      c1.ctx,
      day1
    );
    await c1.flush();
    expect(mock.checkins.size).toBe(1);

    // Instance 2 checks in on day 2.
    const day2 = new Date("2026-12-19T15:00:00Z");
    const c2 = createMockCtx();
    await handleRequest(
      new Request("https://updates.itemizedapp.com/latest.json", {
        headers: {
          "X-Itemized-Instance-Id": UUID_2,
          "X-Itemized-Version": "1.17.0",
          "X-Itemized-OS": "linux",
          "X-Itemized-Arch": "arm64",
          "X-Itemized-Install-Method": "ha_app",
        },
      }),
      env,
      c2.ctx,
      day2
    );
    await c2.flush();
    expect(mock.checkins.size).toBe(2);

    // Instance 1 checks in again next month -> distinct unlinkable hash.
    const nextMonth = new Date("2027-01-02T12:00:00Z");
    const c3 = createMockCtx();
    await handleRequest(
      new Request("https://updates.itemizedapp.com/latest.json", {
        headers: {
          "X-Itemized-Instance-Id": UUID_1,
          "X-Itemized-Version": "1.18.0",
          "X-Itemized-OS": "linux",
          "X-Itemized-Arch": "amd64",
          "X-Itemized-Install-Method": "docker",
        },
      }),
      env,
      c3.ctx,
      nextMonth
    );
    await c3.flush();
    const hashes = new Set(Array.from(mock.checkins.values()).map((r) => r.instance_hash));
    expect(hashes.size).toBe(3);

    // Ensure no raw UUID or IP is stored anywhere.
    const dump = JSON.stringify(Array.from(mock.checkins.values()));
    expect(dump).not.toContain(UUID_1);
    expect(dump).not.toContain(UUID_2);
    expect(dump).not.toContain("203.0.113.42");

    // GET /stats returns aggregated December counts with cache header and no IDs.
    const statsCtx = createMockCtx();
    const statsRes = await handleRequest(
      new Request("https://updates.itemizedapp.com/stats"),
      env,
      statsCtx.ctx,
      day2
    );
    expect(statsRes.status).toBe(200);
    expect(statsRes.headers.get("Cache-Control")).toBe("public, max-age=3600");
    const statsText = await statsRes.text();
    expect(statsText).not.toContain(UUID_1);
    for (const h of hashes) {
      expect(statsText).not.toContain(h);
    }
    const stats = JSON.parse(statsText);
    expect(stats.dau).toBe(1);
    expect(stats.mau).toBe(2);
    expect(stats.breakdowns.versions).toEqual({ "1.17.0": 1, "1.18.0": 1 });
    expect(stats.breakdowns.install_methods).toEqual({ docker: 1, ha_app: 1 });
    expect(stats.breakdowns.os).toEqual({ linux: 2 });
    expect(stats.breakdowns.arch).toEqual({ amd64: 1, arm64: 1 });
  });
});
