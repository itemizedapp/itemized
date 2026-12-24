package printer

import (
	"context"
	"fmt"
	"net"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	EntityItem     = "item"
	EntityProduct  = "product"
	EntityLocation = "location"
)

type LabelPayload struct {
	EntityType         string    `json:"entity_type"`
	ItemID             int64     `json:"item_id,omitempty"`
	ProductID          int64     `json:"product_id,omitempty"`
	LocationID         int64     `json:"location_id,omitempty"`
	ProductName        string    `json:"product_name,omitempty"`
	ItemName           string    `json:"item_name,omitempty"`
	LocationName       string    `json:"location_name,omitempty"`
	ParentLocationName string    `json:"parent_location_name,omitempty"`
	CategoryName       string    `json:"category_name,omitempty"`
	IsFreezer          bool      `json:"is_freezer,omitempty"`
	Barcode            string    `json:"barcode"`
	Quantity           int       `json:"quantity,omitempty"`
	PurchasedOnDate    string    `json:"purchased_on_date,omitempty"`
	DueOnDate          string    `json:"due_on_date,omitempty"`
	PurchasedDate      time.Time `json:"-"`
	DueDate            time.Time `json:"-"`
}

type PrinterConfig struct {
	ID              int64   `json:"id"`
	Name            string  `json:"name"`
	Driver          string  `json:"driver"`
	Endpoint        string  `json:"endpoint"`
	Enabled         bool    `json:"enabled"`
	LabelWidthMM    float64 `json:"label_width_mm"`
	LabelHeightMM   float64 `json:"label_height_mm"`
	DPI             int     `json:"dpi"`
	MediaType       string  `json:"media_type"`
	Rotation        int     `json:"rotation"`
	AutoDetectMedia bool    `json:"auto_detect_media"`
}

// MediaSpec returns the printer's normalized MediaSpec.
func (c PrinterConfig) MediaSpec() (MediaSpec, error) {
	return MediaSpec{
		WidthMM:   c.LabelWidthMM,
		HeightMM:  c.LabelHeightMM,
		DPI:       c.DPI,
		MediaType: c.MediaType,
		Rotation:  c.Rotation,
	}.Normalize(c.Driver)
}

type Driver interface {
	Print(ctx context.Context, cfg PrinterConfig, label *RenderedLabel) error
	MediaReady(ctx context.Context, endpoint string) (string, error)
}

// NormalizeRawTCPEndpoint normalizes a raw TCP printer endpoint into canonical host:port form.
// It accepts host:port, bare host/IP (defaulting port to 9100), IPv6 literals, and URL-formatted
// strings (e.g., http://192.168.1.102:9100, tcp://192.168.1.102, socket://192.168.1.102:9100/).
func NormalizeRawTCPEndpoint(endpoint string) (string, error) {
	raw := strings.TrimSpace(endpoint)
	if raw == "" {
		return "", fmt.Errorf("endpoint is required")
	}

	var host, port string
	if strings.Contains(raw, "://") {
		u, err := url.Parse(raw)
		if err != nil {
			return "", fmt.Errorf("invalid endpoint URL: %w", err)
		}
		host = u.Hostname()
		port = u.Port()
	} else {
		hostPort, _, _ := strings.Cut(raw, "/")
		hostPort = strings.TrimSpace(hostPort)
		if h, p, err := net.SplitHostPort(hostPort); err == nil {
			host = h
			port = p
		} else {
			unbracketed := hostPort
			if strings.HasPrefix(hostPort, "[") && strings.HasSuffix(hostPort, "]") {
				unbracketed = hostPort[1 : len(hostPort)-1]
			}
			if ip := net.ParseIP(unbracketed); ip != nil {
				host = unbracketed
			} else if strings.Contains(hostPort, ":") || strings.ContainsAny(hostPort, "[]") {
				return "", fmt.Errorf("invalid raw tcp endpoint %q", endpoint)
			} else {
				host = hostPort
			}
		}
	}

	host = strings.TrimSpace(host)
	if host == "" || strings.ContainsAny(host, " \t\r\n/") {
		return "", fmt.Errorf("invalid raw tcp endpoint host in %q", endpoint)
	}
	if port == "" {
		port = "9100"
	}
	pNum, err := strconv.Atoi(port)
	if err != nil || pNum < 1 || pNum > 65535 {
		return "", fmt.Errorf("invalid raw tcp endpoint port %q", port)
	}
	return net.JoinHostPort(host, strconv.Itoa(pNum)), nil
}

// ValidatePrinterIP reports whether ip is a safe destination for a printer connection.
// Private LAN addresses and loopback (e.g. local CUPS) are permitted, while unspecified,
// link-local (including cloud metadata 169.254.169.254), and multicast addresses are rejected.
func ValidatePrinterIP(ip net.IP) error {
	addr, ok := netip.AddrFromSlice(ip)
	if !ok {
		return fmt.Errorf("invalid IP address")
	}
	addr = addr.Unmap()
	if !addr.IsValid() || addr.IsUnspecified() || addr.IsLinkLocalUnicast() || addr.IsLinkLocalMulticast() || addr.IsMulticast() {
		return fmt.Errorf("printer endpoint IP %s is not allowed", addr)
	}
	return nil
}

// NormalizeIPPEndpoint validates and canonicalizes an IPP printer HTTP(S) endpoint URL.
// It accepts http://, https://, ipp:// (normalized to http:// with default port 631),
// and ipps:// (normalized to https:// with default port 631), while rejecting credentials,
// fragments, invalid ports, and disallowed IP literals (e.g. link-local/metadata).
func NormalizeIPPEndpoint(endpoint string) (string, error) {
	raw := strings.TrimSpace(endpoint)
	if raw == "" {
		return "", fmt.Errorf("endpoint is required")
	}
	u, err := url.Parse(raw)
	if err != nil {
		return "", fmt.Errorf("invalid ipp endpoint URL: %w", err)
	}

	scheme := strings.ToLower(u.Scheme)
	defaultPort := ""
	switch scheme {
	case "http", "https":
	case "ipp":
		scheme = "http"
		defaultPort = "631"
	case "ipps":
		scheme = "https"
		defaultPort = "631"
	default:
		return "", fmt.Errorf("unsupported ipp endpoint scheme %q", u.Scheme)
	}

	if u.User != nil {
		return "", fmt.Errorf("ipp endpoint must not contain credentials")
	}
	if u.Fragment != "" || u.RawFragment != "" {
		return "", fmt.Errorf("ipp endpoint must not contain a fragment")
	}

	host := strings.TrimSpace(u.Hostname())
	if host == "" || strings.ContainsAny(host, " \t\r\n/") {
		return "", fmt.Errorf("invalid ipp endpoint host in %q", endpoint)
	}
	if ip := net.ParseIP(host); ip != nil {
		if err := ValidatePrinterIP(ip); err != nil {
			return "", err
		}
	}

	port := u.Port()
	if port == "" {
		port = defaultPort
	}
	var canonicalHost string
	if port != "" {
		pNum, err := strconv.Atoi(port)
		if err != nil || pNum < 1 || pNum > 65535 {
			return "", fmt.Errorf("invalid ipp endpoint port %q", port)
		}
		canonicalHost = net.JoinHostPort(host, strconv.Itoa(pNum))
	} else if strings.Contains(host, ":") {
		canonicalHost = "[" + host + "]"
	} else {
		canonicalHost = host
	}

	clean := url.URL{
		Scheme:   scheme,
		Host:     canonicalHost,
		Path:     u.Path,
		RawQuery: u.RawQuery,
	}
	return clean.String(), nil
}

type Service struct {
	drivers map[string]Driver
}

func NewService() *Service {
	return &Service{
		drivers: map[string]Driver{
			DriverIPPZPL:       &IPPDriver{Format: "zpl", InterJobDelay: defaultIPPInterJobDelay},
			DriverRawTCPZPL:    &RawTCPDriver{Protocol: "zpl"},
			DriverIPPPDF:       &IPPDriver{Format: "pdf", InterJobDelay: defaultIPPInterJobDelay},
			DriverBrotherQLTCP: &RawTCPDriver{Protocol: "brother_ql"},
			DriverTSPLTCP:      &RawTCPDriver{Protocol: "tspl"},
			DriverBrowserPDF:   &BrowserPDFDriver{},
		},
	}
}

func (s *Service) RegisterDriver(name string, d Driver) {
	s.drivers[name] = d
}

// ResolveTemplate parses overrideTemplate if non-empty, otherwise loads the embedded default.
func (s *Service) ResolveTemplate(entityType, overrideTemplate string) (Template, error) {
	trimmed := strings.TrimSpace(overrideTemplate)
	if trimmed == "" {
		return DefaultTemplateStruct(entityType)
	}
	return ParseAndValidateTemplate(trimmed)
}

// Render renders a structured template for entityType onto a 1-bit monochrome label.
func (s *Service) Render(entityType, overrideTemplate string, payload LabelPayload, media MediaSpec) (*RenderedLabel, error) {
	tmpl, err := s.ResolveTemplate(entityType, overrideTemplate)
	if err != nil {
		return nil, err
	}
	return RenderLabel(tmpl, payload, media)
}

// DetectMediaSize queries an IPP printer's media-ready attribute and parses its
// physical dimensions in millimeters.
func (s *Service) DetectMediaSize(ctx context.Context, driver, endpoint string) (widthMM, heightMM float64, err error) {
	if !IsIPPDriver(driver) {
		return 0, 0, fmt.Errorf("auto-detect is only supported for IPP printers")
	}
	drv, ok := s.drivers[driver]
	if !ok {
		return 0, 0, fmt.Errorf("unsupported printer driver: %s", driver)
	}
	mr, err := drv.MediaReady(ctx, endpoint)
	if err != nil {
		return 0, 0, fmt.Errorf("query printer media-ready: %w", err)
	}
	w, h, parsed := ParseMediaReady(mr)
	if !parsed {
		return 0, 0, fmt.Errorf("printer did not report a recognized label size")
	}
	return w, h, nil
}

// PrintJob describes a single label to render and print as part of a batch.
type PrintJob struct {
	EntityType       string
	OverrideTemplate string
	Payload          LabelPayload
}

type pacedDriver interface {
	interJobDelay() time.Duration
}

// Print resolves media (querying IPP media-ready when auto_detect_media is enabled),
// renders the structured template, and dispatches to the configured driver.
func (s *Service) Print(ctx context.Context, cfg PrinterConfig, entityType, overrideTemplate string, payload LabelPayload) error {
	errs := s.PrintBatch(ctx, cfg, []PrintJob{{
		EntityType:       entityType,
		OverrideTemplate: overrideTemplate,
		Payload:          payload,
	}})
	if len(errs) > 0 {
		return errs[0]
	}
	return nil
}

// PrintBatch prints a sequence of labels to a single printer, querying IPP media-ready at most
// once per batch when auto_detect_media is enabled and pacing consecutive jobs for drivers that
// require an inter-job delay. It continues attempting remaining jobs if an individual job fails,
// returning one error per failed job.
func (s *Service) PrintBatch(ctx context.Context, cfg PrinterConfig, jobs []PrintJob) []error {
	if len(jobs) == 0 {
		return nil
	}
	drv, ok := s.drivers[cfg.Driver]
	if !ok {
		return []error{fmt.Errorf("unsupported printer driver: %s", cfg.Driver)}
	}
	media, err := cfg.MediaSpec()
	if err != nil {
		return []error{err}
	}
	if cfg.AutoDetectMedia && IsIPPDriver(cfg.Driver) {
		if mr, mrErr := drv.MediaReady(ctx, cfg.Endpoint); mrErr == nil && mr != "" {
			if w, h, parsed := ParseMediaReady(mr); parsed {
				media.WidthMM = w
				media.HeightMM = h
			}
		}
	}

	var delay time.Duration
	if pd, ok := drv.(pacedDriver); ok {
		delay = pd.interJobDelay()
	}

	var errs []error
	for i, job := range jobs {
		if i > 0 && delay > 0 {
			timer := time.NewTimer(delay)
			select {
			case <-ctx.Done():
				timer.Stop()
				errs = append(errs, ctx.Err())
				return errs
			case <-timer.C:
			}
		}
		rendered, renderErr := s.Render(job.EntityType, job.OverrideTemplate, job.Payload, media)
		if renderErr != nil {
			errs = append(errs, renderErr)
			continue
		}
		if printErr := drv.Print(ctx, cfg, rendered); printErr != nil {
			errs = append(errs, printErr)
		}
	}
	return errs
}
