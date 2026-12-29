package notify

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
)

var nonPublicIPPrefixes = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"),       // "This" network (RFC 1122)
	netip.MustParsePrefix("100.64.0.0/10"),   // Shared address space / CGNAT / Tailscale (RFC 6598)
	netip.MustParsePrefix("192.0.0.0/24"),    // IETF protocol assignments (RFC 6890)
	netip.MustParsePrefix("192.0.2.0/24"),    // TEST-NET-1 (RFC 5737)
	netip.MustParsePrefix("198.18.0.0/15"),   // Benchmarking (RFC 2544)
	netip.MustParsePrefix("198.51.100.0/24"), // TEST-NET-2 (RFC 5737)
	netip.MustParsePrefix("203.0.113.0/24"),  // TEST-NET-3 (RFC 5737)
	netip.MustParsePrefix("240.0.0.0/4"),     // Reserved (RFC 1112)
	netip.MustParsePrefix("100::/64"),        // Discard-only (RFC 6666)
	netip.MustParsePrefix("2001:db8::/32"),   // Documentation (RFC 3849)
	netip.MustParsePrefix("64:ff9b::/96"),    // NAT64 well-known prefix (RFC 6052)
	netip.MustParsePrefix("64:ff9b:1::/48"),  // NAT64 local-use prefix (RFC 8215)
}

// ValidatePublicIP reports whether ip is a public unicast address safe for
// outbound Web Push delivery. IPv4-mapped IPv6 addresses are unmapped before
// evaluation so loopback, RFC1918/ULA private, link-local (including cloud
// metadata 169.254.169.254), RFC 6598 shared address space (100.64.0.0/10,
// e.g. CGNAT/Tailscale), IANA special-purpose non-public ranges, unspecified,
// and multicast addresses are rejected.
func ValidatePublicIP(ip net.IP) error {
	addr, ok := netip.AddrFromSlice(ip)
	if !ok {
		return errors.New("invalid IP address")
	}
	addr = addr.Unmap()
	if !addr.IsValid() ||
		!addr.IsGlobalUnicast() ||
		addr.IsPrivate() ||
		addr.IsLoopback() ||
		addr.IsLinkLocalUnicast() ||
		addr.IsLinkLocalMulticast() ||
		addr.IsMulticast() ||
		addr.IsUnspecified() {
		return fmt.Errorf("push endpoint IP %s is not allowed", addr)
	}
	for _, prefix := range nonPublicIPPrefixes {
		if prefix.Contains(addr) {
			return fmt.Errorf("push endpoint IP %s is not allowed", addr)
		}
	}
	return nil
}

// ValidateWebPushEndpoint validates that raw is a public HTTPS Web Push URL
// without credentials, fragments, invalid ports, localhost hosts, or disallowed
// IP literals.
func ValidateWebPushEndpoint(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", errors.New("endpoint is required")
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return "", fmt.Errorf("invalid endpoint URL: %w", err)
	}
	if !strings.EqualFold(u.Scheme, "https") {
		return "", errors.New("endpoint must use https")
	}
	if u.User != nil {
		return "", errors.New("endpoint must not contain credentials")
	}
	if u.Fragment != "" || u.RawFragment != "" {
		return "", errors.New("endpoint must not contain a fragment")
	}
	host := strings.ToLower(strings.TrimSpace(u.Hostname()))
	if host == "" || strings.ContainsAny(host, " \t\r\n/") {
		return "", errors.New("invalid endpoint host")
	}
	if host == "localhost" || strings.HasSuffix(host, ".localhost") {
		return "", errors.New("endpoint host is not allowed")
	}
	if port := u.Port(); port != "" {
		pNum, err := strconv.Atoi(port)
		if err != nil || pNum < 1 || pNum > 65535 {
			return "", errors.New("invalid endpoint port")
		}
	}
	if ip := net.ParseIP(host); ip != nil {
		if err := ValidatePublicIP(ip); err != nil {
			return "", err
		}
	}
	return trimmed, nil
}

func validateTestWebPushEndpoint(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	u, err := url.Parse(trimmed)
	if err != nil {
		return "", fmt.Errorf("invalid endpoint URL: %w", err)
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", errors.New("endpoint must use http or https")
	}
	if strings.TrimSpace(u.Hostname()) == "" {
		return "", errors.New("invalid endpoint host")
	}
	return trimmed, nil
}

func rejectWebPushRedirect(*http.Request, []*http.Request) error {
	return errors.New("web push redirects are not allowed")
}

// safeWebPushDialContext resolves the target host, verifies every resolved IP
// is a public unicast address, and dials the validated IP literal directly to
// prevent SSRF and DNS rebinding.
func safeWebPushDialContext(ctx context.Context, network, addr string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return nil, err
	}
	dialer := &net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}
	if ip := net.ParseIP(host); ip != nil {
		if err := ValidatePublicIP(ip); err != nil {
			return nil, err
		}
		return dialer.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
	}
	ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil {
		return nil, err
	}
	if len(ips) == 0 {
		return nil, fmt.Errorf("could not resolve push endpoint host %q", host)
	}
	for _, ipAddr := range ips {
		if err := ValidatePublicIP(ipAddr.IP); err != nil {
			return nil, err
		}
	}
	var lastErr error
	for _, ipAddr := range ips {
		conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(ipAddr.IP.String(), port))
		if err == nil {
			return conn, nil
		}
		lastErr = err
	}
	return nil, lastErr
}

func cloneDefaultTransport() *http.Transport {
	if base, ok := http.DefaultTransport.(*http.Transport); ok && base != nil {
		return base.Clone()
	}
	return &http.Transport{}
}

// webPushRoundTripper routes direct Web Push requests through directTransport
// (which validates and dials only public unicast IPs) and routes requests that
// match an operator-configured proxy through proxyTransport (which can dial a
// private-IP egress proxy).
type webPushRoundTripper struct {
	proxyFunc       func(*http.Request) (*url.URL, error)
	directTransport *http.Transport
	proxyTransport  *http.Transport
}

func (rt *webPushRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	if rt.proxyFunc != nil {
		proxyURL, err := rt.proxyFunc(req)
		if err != nil {
			return nil, err
		}
		if proxyURL != nil {
			return rt.proxyTransport.RoundTrip(req)
		}
	}
	return rt.directTransport.RoundTrip(req)
}

func newWebPushHTTPClientWithProxy(proxyFunc func(*http.Request) (*url.URL, error)) *http.Client {
	directTransport := cloneDefaultTransport()
	directTransport.Proxy = nil
	directTransport.DialContext = safeWebPushDialContext

	proxyTransport := cloneDefaultTransport()
	proxyTransport.Proxy = proxyFunc
	proxyDialer := &net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}
	proxyTransport.DialContext = proxyDialer.DialContext

	return &http.Client{
		Timeout: 15 * time.Second,
		Transport: &webPushRoundTripper{
			proxyFunc:       proxyFunc,
			directTransport: directTransport,
			proxyTransport:  proxyTransport,
		},
		CheckRedirect: rejectWebPushRedirect,
	}
}

func newWebPushHTTPClient() *http.Client {
	return newWebPushHTTPClientWithProxy(http.ProxyFromEnvironment)
}

// WebPushChannel delivers notifications via the Web Push protocol (RFC 8291/8292).
type WebPushChannel struct {
	Store      *Store
	HTTPClient webpush.HTTPClient
	// AllowInsecureEndpointsForTest disables strict public-HTTPS validation
	// on Send for unit tests backed by httptest.NewServer. Never set in production.
	AllowInsecureEndpointsForTest bool
}

// NewWebPushChannel creates a WebPushChannel backed by store.
func NewWebPushChannel(store *Store) *WebPushChannel {
	return &WebPushChannel{
		Store:      store,
		HTTPClient: newWebPushHTTPClient(),
	}
}

// Type returns ChannelWebPush.
func (c *WebPushChannel) Type() string {
	return ChannelWebPush
}

// Send encrypts msg and POSTs it to the target's Web Push endpoint using the server's VAPID keys.
func (c *WebPushChannel) Send(ctx context.Context, target Target, msg Message) error {
	var cfg WebPushConfig
	if err := json.Unmarshal([]byte(target.ConfigJSON), &cfg); err != nil {
		return fmt.Errorf("parse web push target config: %w", err)
	}
	if cfg.Endpoint == "" || cfg.P256DH == "" || cfg.Auth == "" {
		return fmt.Errorf("%w: incomplete subscription config", ErrTargetGone)
	}
	if !c.AllowInsecureEndpointsForTest {
		cleanEndpoint, err := ValidateWebPushEndpoint(cfg.Endpoint)
		if err != nil {
			return fmt.Errorf("%w: %v", ErrInvalidTarget, err)
		}
		cfg.Endpoint = cleanEndpoint
	}

	keys, err := c.Store.EnsureVAPIDKeys(ctx)
	if err != nil {
		return fmt.Errorf("ensure VAPID keys: %w", err)
	}

	payload, err := json.Marshal(msg)
	if err != nil {
		return fmt.Errorf("marshal push payload: %w", err)
	}

	subscriber := "noreply@itemized.local"
	if base := c.Store.GetBaseURL(ctx); base != "" {
		if u, parseErr := url.Parse(base); parseErr == nil && u.Hostname() != "" && u.Hostname() != "localhost" {
			subscriber = "noreply@" + u.Hostname()
		}
	}

	sub := &webpush.Subscription{
		Endpoint: cfg.Endpoint,
		Keys: webpush.Keys{
			P256dh: cfg.P256DH,
			Auth:   cfg.Auth,
		},
	}

	resp, err := webpush.SendNotificationWithContext(ctx, payload, sub, &webpush.Options{
		HTTPClient:      c.HTTPClient,
		Subscriber:      subscriber,
		VAPIDPublicKey:  keys.PublicKey,
		VAPIDPrivateKey: keys.PrivateKey,
		TTL:             86400,
	})
	if err != nil {
		return fmt.Errorf("send web push: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone {
		return fmt.Errorf("%w (status %d)", ErrTargetGone, resp.StatusCode)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return fmt.Errorf("push service returned status %d", resp.StatusCode)
	}
	return nil
}

// Dispatcher routes Messages to registered Channels across a user's targets.
type Dispatcher struct {
	Store    *Store
	channels map[string]Channel
}

// NewDispatcher creates a Dispatcher with the given channels registered.
func NewDispatcher(store *Store, channels ...Channel) *Dispatcher {
	m := make(map[string]Channel, len(channels))
	for _, ch := range channels {
		if ch != nil {
			m[ch.Type()] = ch
		}
	}
	return &Dispatcher{
		Store:    store,
		channels: m,
	}
}

// Register adds or replaces a delivery Channel.
func (d *Dispatcher) Register(ch Channel) {
	if ch != nil {
		d.channels[ch.Type()] = ch
	}
}

// SendToUser delivers msg to all enrolled targets for userID, pruning stale targets automatically.
func (d *Dispatcher) SendToUser(ctx context.Context, userID int64, msg Message) (DeliveryResult, error) {
	targets, err := d.Store.ListTargets(ctx, userID)
	if err != nil {
		return DeliveryResult{}, err
	}

	var res DeliveryResult
	for _, t := range targets {
		ch, ok := d.channels[t.Channel]
		if !ok {
			res.Failed++
			_ = d.Store.RecordTargetError(ctx, t.ID, fmt.Sprintf("unsupported channel %q", t.Channel))
			continue
		}
		err := ch.Send(ctx, t, msg)
		if err == nil {
			res.Sent++
			_ = d.Store.RecordTargetSuccess(ctx, t.ID)
			continue
		}
		if errors.Is(err, ErrTargetGone) {
			res.Pruned++
			_ = d.Store.DeleteTargetByID(ctx, t.ID)
			continue
		}
		res.Failed++
		_ = d.Store.RecordTargetError(ctx, t.ID, err.Error())
	}
	return res, nil
}
