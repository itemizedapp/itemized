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
              if (normalized.includes("COUNT(DISTINCT instance_hash) AS count FROM checkins WHERE day IN (?, ?)")) {
                const dA = String(params[0]);
                const dB = String(params[1]);
                const seen = new Set<string>();
                for (const row of checkins.values()) {
                  if (row.day === dA || row.day === dB) seen.add(row.instance_hash);
                }
                return { count: seen.size } as T;
              }
              if (normalized.includes("AS new_2d") && normalized.includes("AS dropped_2d")) {
                const newA = String(params[0]);
                const newB = String(params[1]);
                const dropA = String(params[2]);
                const dropB = String(params[3]);
                const month = String(params[4]);
                const bounds = new Map<string, { first: string; last: string }>();
                for (const row of checkins.values()) {
                  if (row.month !== month) continue;
                  const cur = bounds.get(row.instance_hash);
                  if (!cur) {
                    bounds.set(row.instance_hash, { first: row.day, last: row.day });
                  } else {
                    if (row.day < cur.first) cur.first = row.day;
                    if (row.day > cur.last) cur.last = row.day;
                  }
                }
                let new_2d = 0;
                let dropped_2d = 0;
                for (const { first, last } of bounds.values()) {
                  if (first === newA || first === newB) new_2d++;
                  if (last === dropA || last === dropB) dropped_2d++;
                }
                return { new_2d, dropped_2d } as T;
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
    expect(statsRes.headers.get("Cache-Control")).toBe("public, max-age=300");
    const statsText = await statsRes.text();
    expect(statsText).not.toContain(UUID_1);
    for (const h of hashes) {
      expect(statsText).not.toContain(h);
    }
    const stats = JSON.parse(statsText);
    expect(stats.dau).toBe(2);
    expect(stats.mau).toBe(2);
    expect(stats.new_2d).toBe(2);
    expect(stats.dropped_2d).toBe(0);
    expect(stats.breakdowns.versions).toEqual({ "1.17.0": 1, "1.18.0": 1 });
    expect(stats.breakdowns.install_methods).toEqual({ docker: 1, ha_app: 1 });
    expect(stats.breakdowns.os).toEqual({ linux: 2 });
    expect(stats.breakdowns.arch).toEqual({ amd64: 1, arm64: 1 });
  });

  async function seedCheckin(
    env: Env,
    instanceId: string,
    isoDate: string,
    version = "1.18.0"
  ) {
    const { ctx, flush } = createMockCtx();
    await handleRequest(
      new Request("https://updates.itemizedapp.com/latest.json", {
        headers: {
          "X-Itemized-Instance-Id": instanceId,
          "X-Itemized-Version": version,
          "X-Itemized-OS": "linux",
          "X-Itemized-Arch": "amd64",
          "X-Itemized-Install-Method": "docker",
        },
      }),
      env,
      ctx,
      new Date(`${isoDate}T12:00:00Z`)
    );
    await flush();
  }

  function makeUuid(n: number): string {
    return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  }

  it("computes 2-day DAU deduplicating repeated instances across today and yesterday", async () => {
    const mock = createMockD1();
    const env: Env = { DB: mock.db, SECRET_SALT: SALT, RELEASE_PUBLISH_TOKEN: PUBLISH_TOKEN };

    await seedCheckin(env, UUID_1, "2026-12-18");
    await seedCheckin(env, UUID_1, "2026-12-19");
    await seedCheckin(env, UUID_2, "2026-12-18");

    const { ctx } = createMockCtx();
    const res = await handleRequest(
      new Request("https://updates.itemizedapp.com/stats"),
      env,
      ctx,
      new Date("2026-12-19T12:00:00Z")
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=300");
    const stats = JSON.parse(await res.text());
    expect(stats.dau).toBe(2);
    expect(stats.mau).toBe(2);
  });

  it("uses max(today, yesterday) for DAU on UTC day 1 to avoid cross-month double-counting", async () => {
    const mock = createMockD1();
    const env: Env = { DB: mock.db, SECRET_SALT: SALT, RELEASE_PUBLISH_TOKEN: PUBLISH_TOKEN };
    const UUID_3 = makeUuid(3);

    await seedCheckin(env, UUID_1, "2026-12-31");
    await seedCheckin(env, UUID_2, "2026-12-31");
    await seedCheckin(env, UUID_1, "2027-01-01");

    const ctx1 = createMockCtx();
    const res1 = await handleRequest(
      new Request("https://updates.itemizedapp.com/stats"),
      env,
      ctx1.ctx,
      new Date("2027-01-01T06:00:00Z")
    );
    const stats1 = JSON.parse(await res1.text());
    expect(stats1.dau).toBe(2);
    expect(stats1.new_2d).toBeNull();
    expect(stats1.dropped_2d).toBeNull();

    // Once day 1 surpasses yesterday, DAU reflects today's higher count.
    await seedCheckin(env, UUID_2, "2027-01-01");
    await seedCheckin(env, UUID_3, "2027-01-01");

    const ctx2 = createMockCtx();
    const res2 = await handleRequest(
      new Request("https://updates.itemizedapp.com/stats"),
      env,
      ctx2.ctx,
      new Date("2027-01-01T18:00:00Z")
    );
    const stats2 = JSON.parse(await res2.text());
    expect(stats2.dau).toBe(3);
    expect(stats2.new_2d).toBeNull();
    expect(stats2.dropped_2d).toBeNull();
  });

  it("computes new_2d and grace-buffered dropped_2d with no identifiers or hashes", async () => {
    const mock = createMockD1();
    const env: Env = { DB: mock.db, SECRET_SALT: SALT, RELEASE_PUBLISH_TOKEN: PUBLISH_TOKEN };

    const continuing = makeUuid(10); // 2026-12-10 .. 2026-12-27
    const graceDay = makeUuid(11); // 2026-12-10 .. 2026-12-25 (D-2, excluded)
    const droppedD3 = makeUuid(12); // 2026-12-10 .. 2026-12-24 (D-3, included)
    const droppedD4 = makeUuid(13); // 2026-12-10 .. 2026-12-23 (D-4, included)
    const olderChurned = makeUuid(14); // 2026-12-10 .. 2026-12-22 (D-5, excluded)
    const newD1 = makeUuid(15); // 2026-12-26 (D-1, included)
    const newD0 = makeUuid(16); // 2026-12-27 (D, included)

    await seedCheckin(env, continuing, "2026-12-10");
    await seedCheckin(env, continuing, "2026-12-27");
    await seedCheckin(env, graceDay, "2026-12-10");
    await seedCheckin(env, graceDay, "2026-12-25");
    await seedCheckin(env, droppedD3, "2026-12-10");
    await seedCheckin(env, droppedD3, "2026-12-24");
    await seedCheckin(env, droppedD4, "2026-12-10");
    await seedCheckin(env, droppedD4, "2026-12-23");
    await seedCheckin(env, olderChurned, "2026-12-10");
    await seedCheckin(env, olderChurned, "2026-12-22");
    await seedCheckin(env, newD1, "2026-12-26");
    await seedCheckin(env, newD0, "2026-12-27");

    const { ctx } = createMockCtx();
    const res = await handleRequest(
      new Request("https://updates.itemizedapp.com/stats"),
      env,
      ctx,
      new Date("2026-12-27T12:00:00Z")
    );
    expect(res.status).toBe(200);
    const text = await res.text();
    for (const id of [continuing, graceDay, droppedD3, droppedD4, olderChurned, newD1, newD0]) {
      expect(text).not.toContain(id);
    }
    for (const row of mock.checkins.values()) {
      expect(text).not.toContain(row.instance_hash);
    }
    const stats = JSON.parse(text);
    expect(stats.new_2d).toBe(2);
    expect(stats.dropped_2d).toBe(2);
    expect(stats.dau).toBe(3); // continuing + newD1 + newD0
    expect(stats.mau).toBe(7);
  });

  it("returns null for new_2d and dropped_2d on UTC days 1 through 4 and numbers on day 5", async () => {
    const mock = createMockD1();
    const env: Env = { DB: mock.db, SECRET_SALT: SALT, RELEASE_PUBLISH_TOKEN: PUBLISH_TOKEN };

    await seedCheckin(env, UUID_1, "2027-01-01");
    await seedCheckin(env, UUID_2, "2027-01-04");

    for (const day of ["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04"]) {
      const { ctx } = createMockCtx();
      const res = await handleRequest(
        new Request("https://updates.itemizedapp.com/stats"),
        env,
        ctx,
        new Date(`${day}T12:00:00Z`)
      );
      const stats = JSON.parse(await res.text());
      expect(stats.new_2d).toBeNull();
      expect(stats.dropped_2d).toBeNull();
    }

    const day5Ctx = createMockCtx();
    const day5Res = await handleRequest(
      new Request("https://updates.itemizedapp.com/stats"),
      env,
      day5Ctx.ctx,
      new Date("2027-01-05T12:00:00Z")
    );
    const day5Stats = JSON.parse(await day5Res.text());
    expect(day5Stats.new_2d).toBe(1); // UUID_2 first seen on 2027-01-04 (D-1)
    expect(day5Stats.dropped_2d).toBe(1); // UUID_1 last seen on 2027-01-01 (D-4)
  });
});
