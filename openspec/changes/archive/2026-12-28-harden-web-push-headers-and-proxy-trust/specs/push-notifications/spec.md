# Spec Delta

## ADDED Requirements

### Requirement: Web Push endpoint validation and SSRF protection
The system SHALL validate Web Push target endpoints using URL parsing requiring `https`, no credentials, no fragments, a non-localhost host, and no disallowed IP literals on registration and before delivery. Outbound Web Push requests SHALL refuse redirects, resolve and dial only public unicast IPs (blocking loopback, private, link-local, unspecified, and multicast addresses), and sanitize non-2xx upstream errors without echoing response bodies.

#### Scenario: Spoofed prefix or plain HTTP endpoint is rejected
- **WHEN** an authenticated user calls `POST /api/notifications/targets` with `http://127.0.0.1.evil.com/push`, `http://localhost:8080/push`, or `http://127.0.0.1/push`
- **THEN** the system rejects the request with HTTP `422` and does not store the target

#### Scenario: Private, loopback, or link-local IP endpoint is rejected
- **WHEN** an authenticated user registers or attempts delivery to an `https://` endpoint whose IP literal or resolved DNS address is loopback, private (RFC 1918/ULA), link-local (including `169.254.169.254`), unspecified, multicast, or IPv4-mapped equivalent
- **THEN** registration returns HTTP `422` or outbound dialing is refused without connecting to that address

#### Scenario: HTTP redirects from a push endpoint are refused
- **WHEN** a Web Push endpoint responds with a `3xx` redirect to another URL
- **THEN** the outbound Web Push client refuses to follow the redirect and treats delivery as failed

#### Scenario: Non-2xx upstream push errors are sanitized
- **WHEN** a Web Push endpoint returns a non-2xx HTTP status (other than `404` or `410`) with a body containing internal details
- **THEN** the returned error and stored `last_error` report only the HTTP status code without copying upstream response body bytes
