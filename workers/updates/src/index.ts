export interface Env {
  DB: D1Database;
  SECRET_SALT: string;
  RELEASE_PUBLISH_TOKEN: string;
}

export interface ReleaseMetadata {
  version: string;
  tag: string;
  release_url: string;
  published_at: string;
}

export interface CheckinHeaders {
  instanceId: string;
  version: string;
  os: string;
  arch: string;
  installMethod: string;
}

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STABLE_SEMVER_RE = /^\d+\.\d+\.\d+$/;
const ANY_SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const PLATFORM_TOKEN_RE = /^[a-z0-9_-]{1,32}$/;
const ALLOWED_INSTALL_METHODS = new Set(["docker", "ha_app", "binary"]);

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    },
  });
}

/**
 * Constant-time string comparison to avoid timing leaks on Bearer tokens.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Computes a monthly salted SHA-256 hex digest. Rotating the input with
 * YYYY-MM cryptographically breaks cross-month linkability with no cron jobs.
 */
export async function hashInstanceForMonth(
  instanceId: string,
  month: string,
  salt: string
): Promise<string> {
  const data = new TextEncoder().encode(`${instanceId.toLowerCase()}:${month}:${salt}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

/**
 * Extracts and strictly validates technical metadata headers.
 * Never reads CF-Connecting-IP, X-Forwarded-For, or request.cf.
 */
export function parseCheckinHeaders(headers: Headers): CheckinHeaders | null {
  const instanceId = (headers.get("X-Itemized-Instance-Id") ?? "").trim().toLowerCase();
  const versionRaw = (headers.get("X-Itemized-Version") ?? "").trim().replace(/^v/i, "");
  const os = (headers.get("X-Itemized-OS") ?? "").trim().toLowerCase();
  const arch = (headers.get("X-Itemized-Arch") ?? "").trim().toLowerCase();
  const installMethod = (headers.get("X-Itemized-Install-Method") ?? "").trim().toLowerCase();

  if (!UUID_V4_RE.test(instanceId)) return null;
  if (!versionRaw || versionRaw.toLowerCase() === "dev" || !ANY_SEMVER_RE.test(versionRaw)) return null;
  if (!PLATFORM_TOKEN_RE.test(os)) return null;
  if (!PLATFORM_TOKEN_RE.test(arch)) return null;
  if (!ALLOWED_INSTALL_METHODS.has(installMethod)) return null;

  return {
    instanceId,
    version: versionRaw,
    os,
    arch,
    installMethod,
  };
}

export function validateReleasePayload(input: unknown): { data?: ReleaseMetadata; error?: string } {
  if (!input || typeof input !== "object") {
    return { error: "invalid json payload" };
  }
  const obj = input as Record<string, unknown>;
  const version = typeof obj.version === "string" ? obj.version.trim().replace(/^v/i, "") : "";
  const tag = typeof obj.tag === "string" ? obj.tag.trim() : "";
  const releaseUrl = typeof obj.release_url === "string" ? obj.release_url.trim() : "";
  const publishedAt = typeof obj.published_at === "string" ? obj.published_at.trim() : "";

  if (!version || version.includes("-") || !STABLE_SEMVER_RE.test(version)) {
    return { error: "version must be a stable major.minor.patch semver" };
  }
  if (tag !== `v${version}`) {
    return { error: "tag must match v<version>" };
  }
  try {
    const parsed = new URL(releaseUrl);
    if (parsed.protocol !== "https:") {
      return { error: "release_url must use https" };
    }
  } catch {
    return { error: "release_url must be a valid https URL" };
  }
  if (!publishedAt || Number.isNaN(Date.parse(publishedAt))) {
    return { error: "published_at must be a valid ISO timestamp" };
  }

  return {
    data: {
      version,
      tag,
      release_url: releaseUrl,
      published_at: publishedAt,
    },
  };
}

function utcDayAndMonth(now: Date): { day: string; month: string } {
  const iso = now.toISOString();
  return {
    day: iso.slice(0, 10),
    month: iso.slice(0, 7),
  };
}

function utcDayAndMonthOffset(now: Date, deltaDays: number): { day: string; month: string } {
  const shifted = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + deltaDays)
  );
  return utcDayAndMonth(shifted);
}

async function recordCheckin(
  env: Env,
  checkin: CheckinHeaders,
  now: Date
): Promise<void> {
  if (!env.SECRET_SALT) return;
  const { day, month } = utcDayAndMonth(now);
  const instanceHash = await hashInstanceForMonth(checkin.instanceId, month, env.SECRET_SALT);
  await env.DB.prepare(
    `INSERT INTO checkins (day, month, instance_hash, version, os, arch, install_method)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(day, instance_hash) DO UPDATE SET
       version = excluded.version,
       os = excluded.os,
       arch = excluded.arch,
       install_method = excluded.install_method`
  )
    .bind(day, month, instanceHash, checkin.version, checkin.os, checkin.arch, checkin.installMethod)
    .run();
}

async function handleLatest(request: Request, env: Env, ctx: ExecutionContext, now: Date): Promise<Response> {
  const row = await env.DB.prepare(
    `SELECT version, tag, release_url, published_at FROM release_metadata WHERE id = 1`
  ).first<ReleaseMetadata>();

  const checkin = parseCheckinHeaders(request.headers);
  if (checkin && env.SECRET_SALT) {
    ctx.waitUntil(recordCheckin(env, checkin, now).catch(() => {}));
  }

  if (!row) {
    return jsonResponse({ error: "release metadata not initialized" }, 404, {
      "Cache-Control": "no-store",
    });
  }
  return jsonResponse(row, 200, {
    "Cache-Control": "no-store",
  });
}

async function handlePublishRelease(request: Request, env: Env, now: Date): Promise<Response> {
  if (!env.RELEASE_PUBLISH_TOKEN) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }
  const authHeader = request.headers.get("Authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token || !constantTimeEqual(token, env.RELEASE_PUBLISH_TOKEN)) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "invalid json" }, 400);
  }

  const validated = validateReleasePayload(body);
  if (!validated.data) {
    return jsonResponse({ error: validated.error ?? "invalid payload" }, 422);
  }

  const { version, tag, release_url, published_at } = validated.data;
  await env.DB.prepare(
    `INSERT INTO release_metadata (id, version, tag, release_url, published_at, updated_at)
     VALUES (1, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       version = excluded.version,
       tag = excluded.tag,
       release_url = excluded.release_url,
       published_at = excluded.published_at,
       updated_at = excluded.updated_at`
  )
    .bind(version, tag, release_url, published_at, now.toISOString())
    .run();

  return jsonResponse(validated.data, 200);
}

interface BreakdownRow {
  key: string;
  count: number;
}

function rowsToMap(rows: BreakdownRow[] | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows ?? []) {
    if (row && typeof row.key === "string" && typeof row.count === "number") {
      out[row.key] = row.count;
    }
  }
  return out;
}

async function queryBreakdown(env: Env, month: string, column: "version" | "install_method" | "os" | "arch"): Promise<Record<string, number>> {
  const res = await env.DB.prepare(
    `SELECT c.${column} AS key, COUNT(*) AS count
     FROM checkins c
     INNER JOIN (
       SELECT instance_hash, MAX(day) AS max_day
       FROM checkins
       WHERE month = ?
       GROUP BY instance_hash
     ) latest
       ON c.instance_hash = latest.instance_hash AND c.day = latest.max_day
     WHERE c.month = ?
     GROUP BY c.${column}
     ORDER BY count DESC, key ASC`
  )
    .bind(month, month)
    .all<BreakdownRow>();
  return rowsToMap(res.results);
}

async function handleStats(request: Request, env: Env, ctx: ExecutionContext, now: Date): Promise<Response> {
  const cache = typeof caches !== "undefined" ? (caches as unknown as { default?: Cache }).default : undefined;
  const cacheKey = new Request(request.url, { method: "GET" });
  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const { day, month } = utcDayAndMonth(now);
  const yesterday = utcDayAndMonthOffset(now, -1);

  let dau: number;
  if (yesterday.month === month) {
    const dauRow = await env.DB.prepare(
      `SELECT COUNT(DISTINCT instance_hash) AS count FROM checkins WHERE day IN (?, ?)`
    )
      .bind(yesterday.day, day)
      .first<{ count: number }>();
    dau = Number(dauRow?.count ?? 0);
  } else {
    // On UTC day 1, yesterday uses the prior month's salt; take max to avoid ~2x double-counting.
    const [todayRow, yesterdayRow] = await Promise.all([
      env.DB.prepare(`SELECT COUNT(*) AS count FROM checkins WHERE day = ?`)
        .bind(day)
        .first<{ count: number }>(),
      env.DB.prepare(`SELECT COUNT(*) AS count FROM checkins WHERE day = ?`)
        .bind(yesterday.day)
        .first<{ count: number }>(),
    ]);
    dau = Math.max(Number(todayRow?.count ?? 0), Number(yesterdayRow?.count ?? 0));
  }

  let new_2d: number | null = null;
  let dropped_2d: number | null = null;
  if (now.getUTCDate() >= 5) {
    const d3 = utcDayAndMonthOffset(now, -3);
    const d4 = utcDayAndMonthOffset(now, -4);
    const churnRow = await env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN first_day IN (?, ?) THEN 1 ELSE 0 END), 0) AS new_2d,
         COALESCE(SUM(CASE WHEN last_day IN (?, ?) THEN 1 ELSE 0 END), 0) AS dropped_2d
       FROM (
         SELECT instance_hash, MIN(day) AS first_day, MAX(day) AS last_day
         FROM checkins
         WHERE month = ?
         GROUP BY instance_hash
       )`
    )
      .bind(yesterday.day, day, d4.day, d3.day, month)
      .first<{ new_2d: number; dropped_2d: number }>();
    new_2d = Number(churnRow?.new_2d ?? 0);
    dropped_2d = Number(churnRow?.dropped_2d ?? 0);
  }

  const mauRow = await env.DB.prepare(`SELECT COUNT(DISTINCT instance_hash) AS count FROM checkins WHERE month = ?`)
    .bind(month)
    .first<{ count: number }>();

  const [versions, install_methods, os, arch] = await Promise.all([
    queryBreakdown(env, month, "version"),
    queryBreakdown(env, month, "install_method"),
    queryBreakdown(env, month, "os"),
    queryBreakdown(env, month, "arch"),
  ]);

  const response = jsonResponse(
    {
      generated_at: now.toISOString(),
      day,
      month,
      dau,
      mau: Number(mauRow?.count ?? 0),
      new_2d,
      dropped_2d,
      breakdowns: {
        versions,
        install_methods,
        os,
        arch,
      },
    },
    200,
    {
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    }
  );

  if (cache) {
    ctx.waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}));
  }
  return response;
}

export async function handleRequest(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  now = new Date()
): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/latest.json") {
    return handleLatest(request, env, ctx, now);
  }
  if (request.method === "PUT" && url.pathname === "/internal/release") {
    return handlePublishRelease(request, env, now);
  }
  if (request.method === "GET" && url.pathname === "/stats") {
    return handleStats(request, env, ctx, now);
  }
  return jsonResponse({ error: "not found" }, 404);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return handleRequest(request, env, ctx);
  },
};
