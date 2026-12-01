/**
 * Runtime deployment base path.
 *
 * The Go server injects a `<meta name="itemized-base-path">` element into every
 * SPA shell response. Read it once at module load so the router, network calls,
 * Service Worker, and generated Help content all agree on the current prefix.
 */

const META_NAME = "itemized-base-path";

export function normalizeBase(raw: string | null | undefined): string {
  let value = (raw ?? "").trim();
  if (!value) return "/";
  if (!value.startsWith("/")) value = `/${value}`;
  value = value.replace(/\/{2,}/g, "/");
  value = value.replace(/\/+$/, "");
  return value === "" ? "/" : value;
}

function readMetaBasePath(): string {
  if (typeof document === "undefined") return "/";
  const meta = document.querySelector(`meta[name="${META_NAME}"]`);
  return normalizeBase(meta?.getAttribute("content"));
}

/** Normalized deployment prefix: always "/" or "/x/y" without a trailing slash. */
export const appBasePath = readMetaBasePath();

const ABSOLUTE_OR_PROTOCOL_RELATIVE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

function splitSuffix(path: string): { core: string; suffix: string } {
  const index = path.search(/[?#]/);
  if (index === -1) return { core: path, suffix: "" };
  return { core: path.slice(0, index), suffix: path.slice(index) };
}

/**
 * Joins a logical same-origin app path to the deployment prefix exactly once.
 * Absolute, blob, and protocol-relative URLs pass through untouched.
 */
export function withBase(path: string): string {
  if (!path) {
    return appBasePath === "/" ? "/" : `${appBasePath}/`;
  }
  if (ABSOLUTE_OR_PROTOCOL_RELATIVE.test(path)) return path;
  if (!path.startsWith("/")) return path;

  const { core, suffix } = splitSuffix(path);
  const normalizedCore = core.replace(/\/{2,}/g, "/");

  if (appBasePath === "/") return normalizedCore + suffix;
  if (normalizedCore === appBasePath) return appBasePath + suffix;
  if (normalizedCore === `${appBasePath}/`) return `${appBasePath}/${suffix}`;
  if (normalizedCore.startsWith(`${appBasePath}/`)) return normalizedCore + suffix;
  if (normalizedCore === "/") return `${appBasePath}/${suffix}`;
  return appBasePath + normalizedCore + suffix;
}

/** Strips the deployment prefix from a path only on a segment boundary. */
export function withoutBase(path: string): string {
  if (appBasePath === "/") return path;
  if (!path.startsWith("/")) return path;

  const { core, suffix } = splitSuffix(path);
  if (core === appBasePath) return `/${suffix}`;
  if (core === `${appBasePath}/`) return `/${suffix}`;
  if (core.startsWith(`${appBasePath}/`)) return core.slice(appBasePath.length) + suffix;
  return path;
}

/**
 * Rewrites root-relative href/src attributes in generated HTML through the
 * deployment helper, leaving absolute, protocol-relative, and blob URLs alone.
 */
export function withBaseInHTML(html: string): string {
  if (appBasePath === "/") return html;
  return html.replace(
    /(\b(?:href|src)=")(\/(?!\/)[^"]*)(")/gi,
    (_match, prefix: string, path: string, suffix: string) => prefix + withBase(path) + suffix
  );
}
