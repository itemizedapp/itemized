# Design

## Context

See `proposal.md` for motivation. The current HA-mode implementation has two trust-boundary gaps:

- `requireAuthMiddleware` and the public auth-status path call `auth.ValidateToken` for any Bearer value. `ValidateToken` accepts both `itm_...` API tokens and persisted session tokens, so legacy local session tokens authenticate in HA mode from any peer.
- `requestBaseURL` honors `X-Forwarded-Proto`/`X-Forwarded-Host` whenever `TRUST_PROXY=true`. The HA wrapper sets that flag, so a direct request to a published port can influence derived QR and base URLs even though its peer is outside `HA_TRUSTED_PROXIES`.

The existing peer-trust helper (`peerTrustedByHA`) already binds HA header trust and ingress-path trust to the direct TCP peer. This change reuses that boundary for token classification and forwarded-header trust.

## Goals / Non-Goals

**Goals:**
- Ensure HA mode accepts Bearer authentication only from `itm_...` Personal API Tokens.
- Ensure non-`itm_` Bearer values fail with 401 and never fall back to HA header authentication.
- Ensure HA-mode forwarded-header URL derivation is limited to peers in `HA_TRUSTED_PROXIES`.
- Preserve all local-mode behavior, including `TRUST_PROXY=true` forwarded-header handling.

**Non-Goals:**
- Changing API-token generation, expiry, or role syncing.
- Revoking legacy local sessions or API tokens at startup.
- Adding Supervisor API calls or periodic HA role reconciliation.
- Changing `TRUST_PROXY` semantics for `AUTH_MODE=local`.

## Decisions

### 1. Classify HA-mode Bearer tokens before validation

- **Choice:** In `AUTH_MODE=home_assistant`, require `Authorization: Bearer` values to start with `auth.APITokenPrefix` (`itm_`). Reject any other Bearer value with HTTP 401 before calling `ValidateToken`. For `GET /api/auth/status`, treat a non-`itm_` Bearer as unauthenticated (`user: null`) and do not fall back to HA headers.
- **Rationale:** The spec's portable cross-peer credential is the Personal API Token. Prefix classification is explicit and avoids relying on the token store to distinguish session kinds. It fails closed for legacy local session tokens.
- **Implementation shape:** Keep one shared helper for HA Bearer extraction/classification so `requireAuthMiddleware` and `bearerOrHAUser` cannot diverge. The presence of any Bearer header suppresses header fallback; only an absent Bearer header permits trusted-header auth.
- **Alternatives considered:**
  - *Check the session `kind` in `ValidateToken`:* would require changing the shared token API and still lets other non-`itm_` credentials through.
  - *Delete legacy sessions on HA startup:* heavier, destructive, and does not protect against a token captured before startup.

### 2. Reuse `peerTrustedByHA` for forwarded-header trust

- **Choice:** Introduce a request-level predicate equivalent to `s.TrustProxy && (!s.isHomeAssistantMode() || s.peerTrustedByHA(r))`. Use it in `requestBaseURL` before honoring `X-Forwarded-Proto`/`X-Forwarded-Host`. In local mode the predicate reduces to `s.TrustProxy`; in HA mode it additionally requires a trusted direct peer.
- **Rationale:** The same network boundary that authorizes HA headers should authorize forwarded host/proto values that influence durable URLs. This keeps local reverse-proxy deployments unchanged while making HA mode fail closed on a published port.
- **Alternatives considered:**
  - *Ignore forwarded headers entirely in HA mode:* would break the intended Supervisor/Nabu Casa origin derivation when the app is reached through trusted ingress.
  - *Require a separate environment flag:* adds configuration without improving the existing trust model.

### 3. Regression coverage at both API and URL layers

- **Choice:** Add integration tests for legacy session Bearer tokens, non-`itm_` tokens on trusted peers, and `itm_` tokens from untrusted peers; add URL-derivation tests for trusted/untrusted forwarded hosts and local-mode compatibility.
- **Rationale:** These are security regressions where a passing UI test is insufficient. Tests must assert status codes and the effective URL/host, not just authentication success.

## Risks / Trade-offs

- **Clients using legacy local session Bearer tokens in HA mode stop working** → This is the intended security fix; `itm_` Personal API Tokens are unaffected. Document the restriction in HA-mode docs and the changelog.
- **A trusted proxy configured in `HA_TRUSTED_PROXIES` can still supply forwarded host/proto** → Operators must ensure that proxy strips client-supplied `X-Forwarded-*` and `X-Remote-User-*` headers; document this explicitly.
- **Local-mode regression** → Add a test proving `TRUST_PROXY=true` still honors forwarded headers in `AUTH_MODE=local`.
- **Token prefix is a string convention** → Use the existing exported `APITokenPrefix` constant so the test and implementation share the same source.

## Migration Plan

1. Deploy the updated binary/image; no schema migration or data rewrite is needed.
2. Existing `itm_...` Personal API Tokens continue to work from any peer.
3. Legacy local session Bearer tokens are ignored in HA mode; switching `AUTH_MODE` back to `local` restores local session behavior.
4. Rollback is a normal binary/image rollback; no stored state changes are required.
