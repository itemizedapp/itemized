# Spec Delta

## MODIFIED Requirements

### Requirement: Web Push endpoint validation and SSRF protection
The system SHALL validate Web Push endpoints using URL parsing requiring `https`, no credentials, no fragments, a non-localhost host, and no non-public IP literals (including `100.64.0.0/10` and IANA special-purpose ranges). Direct delivery SHALL refuse redirects, dial only public unicast IPs, and sanitize non-2xx errors. When `HTTPS_PROXY`/`HTTP_PROXY` applies, requests SHALL route through that proxy while retaining endpoint validation and redirect blocking.

#### Scenario: Spoofed prefix or plain HTTP endpoint is rejected
- **WHEN** an authenticated user calls `POST /api/notifications/targets` with `http://127.0.0.1.evil.com/push`, `http://localhost:8080/push`, or `http://127.0.0.1/push`
- **THEN** the system rejects the request with HTTP `422` and does not store the target

#### Scenario: Private, loopback, or link-local IP endpoint is rejected
- **WHEN** an authenticated user registers or attempts delivery to an `https://` endpoint whose IP literal or resolved DNS address is loopback, private (RFC 1918/ULA), link-local (including `169.254.169.254`), unspecified, multicast, or IPv4-mapped equivalent
- **THEN** registration returns HTTP `422` or outbound dialing is refused without connecting to that address

#### Scenario: Shared address space (CGNAT) and special-purpose IPs are rejected
- **WHEN** an authenticated user registers or attempts direct delivery to an `https://` endpoint whose IP literal or resolved DNS address falls in RFC 6598 shared address space (`100.64.0.0/10`, such as Tailscale addresses), IANA special-purpose non-public ranges (`0.0.0.0/8`, `192.0.0.0/24`, `192.0.2.0/24`, `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24`, `240.0.0.0/4`, `100::/64`, `2001:db8::/32`, `64:ff9b::/96`, `64:ff9b:1::/48`), or their IPv4-mapped IPv6 equivalents
- **THEN** registration returns HTTP `422` or direct outbound dialing is refused without connecting to that address

#### Scenario: Operator-configured outbound HTTP proxy is honored for Web Push delivery
- **WHEN** an operator configures an outbound proxy (for example `HTTPS_PROXY` pointing to a private-IP proxy) that applies to a valid Web Push endpoint
- **THEN** the Web Push client routes the request through the configured proxy without rejecting the proxy's private IP address
- **AND** endpoint validation and redirect refusal remain enforced

#### Scenario: HTTP redirects from a push endpoint are refused
- **WHEN** a Web Push endpoint responds with a `3xx` redirect to another URL
- **THEN** the outbound Web Push client refuses to follow the redirect and treats delivery as failed

#### Scenario: Non-2xx upstream push errors are sanitized
- **WHEN** a Web Push endpoint returns a non-2xx HTTP status (other than `404` or `410`) with a body containing internal details
- **THEN** the returned error and stored `last_error` report only the HTTP status code without copying upstream response body bytes
