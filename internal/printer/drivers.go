package printer

import (
	"bytes"
	"compress/zlib"
	"context"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"time"

	"github.com/OpenPrinting/goipp"
)

const (
	DriverIPPZPL       = "ipp_zpl"
	DriverRawTCPZPL    = "raw_tcp_zpl"
	DriverIPPPDF       = "ipp_pdf"
	DriverBrotherQLTCP = "brother_ql_tcp"
	DriverTSPLTCP      = "tspl_tcp"
	DriverBrowserPDF   = "browser_pdf"
)

// IsValidDriver reports whether driver is one of the 6 supported driver identifiers.
func IsValidDriver(driver string) bool {
	switch driver {
	case DriverIPPZPL, DriverRawTCPZPL, DriverIPPPDF, DriverBrotherQLTCP, DriverTSPLTCP, DriverBrowserPDF:
		return true
	default:
		return false
	}
}

// IsRawTCPDriver reports whether driver communicates over raw TCP (:9100 default).
func IsRawTCPDriver(driver string) bool {
	return driver == DriverRawTCPZPL || driver == DriverBrotherQLTCP || driver == DriverTSPLTCP
}

// IsIPPDriver reports whether driver communicates via IPP.
func IsIPPDriver(driver string) bool {
	return driver == DriverIPPZPL || driver == DriverIPPPDF
}

// DefaultDPI returns the standard native DPI for a given driver.
func DefaultDPI(driver string) int {
	switch driver {
	case DriverRawTCPZPL, DriverTSPLTCP:
		return 203
	default:
		return 300
	}
}

// EncodeZPL encodes a rendered 1-bit monochrome label as ZPL II :Z64:-compressed ^GFA graphics
// (RFC 1950 zlib + Base64 + CRC-16/XMODEM). ^PW and ^LL are intentionally omitted so Zebra ZSB
// RFID smart cartridges and calibrated ZPL printers use their native media dimensions without
// aborting on media conflicts.
func EncodeZPL(r *RenderedLabel) []byte {
	w := r.WidthDots
	h := r.HeightDots
	rowBytes := (w + 7) / 8
	totalBytes := rowBytes * h

	// ZPL ^GFA: bit 1 = black, bit 0 = white.
	raw := make([]byte, totalBytes)
	for y := 0; y < h; y++ {
		rowOff := y * rowBytes
		for x := 0; x < w; x++ {
			if r.Bitmap.GrayAt(x, y).Y < 128 {
				raw[rowOff+(x/8)] |= 1 << (7 - uint(x%8))
			}
		}
	}

	z64 := encodeZPLZ64(raw)
	var buf bytes.Buffer
	fmt.Fprintf(&buf, "^XA\n^FO0,0^GFA,%d,%d,%d,%s^FS\n^XZ\n",
		totalBytes, totalBytes, rowBytes, z64)
	return buf.Bytes()
}

// encodeZPLZ64 compresses raw 1-bit bitmap bytes into Zebra's :Z64:<base64>:<crc16> format.
func encodeZPLZ64(raw []byte) string {
	var zbuf bytes.Buffer
	zw := zlib.NewWriter(&zbuf)
	_, _ = zw.Write(raw)
	_ = zw.Close()

	b64 := base64.StdEncoding.EncodeToString(zbuf.Bytes())
	crc := crc16XMODEM([]byte(b64))
	return fmt.Sprintf(":Z64:%s:%04X", b64, crc)
}

// crc16XMODEM computes the CRC-16/XMODEM checksum (poly 0x1021, init 0x0000, non-reflected,
// no final XOR) required by ZPL II :Z64: over the ASCII Base64 payload bytes.
func crc16XMODEM(data []byte) uint16 {
	var crc uint16
	for _, b := range data {
		crc ^= uint16(b) << 8
		for i := 0; i < 8; i++ {
			if crc&0x8000 != 0 {
				crc = (crc << 1) ^ 0x1021
			} else {
				crc <<= 1
			}
		}
	}
	return crc
}

// EncodeTSPL encodes a rendered 1-bit monochrome label as TSPL2 BITMAP commands.
func EncodeTSPL(r *RenderedLabel) []byte {
	w := r.WidthDots
	h := r.HeightDots
	rowBytes := (w + 7) / 8

	// TSPL BITMAP: bit 0 = black, bit 1 = white (inverted relative to ZPL).
	raw := make([]byte, rowBytes*h)
	for i := range raw {
		raw[i] = 0xFF
	}
	for y := 0; y < h; y++ {
		rowOff := y * rowBytes
		for x := 0; x < w; x++ {
			if r.Bitmap.GrayAt(x, y).Y < 128 {
				raw[rowOff+(x/8)] &^= 1 << (7 - uint(x%8))
			}
		}
	}

	gapMM := 2
	if r.Media.MediaType == MediaTypeContinuous {
		gapMM = 0
	}

	var buf bytes.Buffer
	fmt.Fprintf(&buf, "SIZE %.2f mm, %.2f mm\r\n", r.Media.WidthMM, r.Media.HeightMM)
	fmt.Fprintf(&buf, "GAP %d mm, 0 mm\r\n", gapMM)
	buf.WriteString("DIRECTION 1\r\n")
	buf.WriteString("CLS\r\n")
	fmt.Fprintf(&buf, "BITMAP 0,0,%d,%d,0,", rowBytes, h)
	buf.Write(raw)
	buf.WriteString("\r\nPRINT 1,1\r\n")
	return buf.Bytes()
}

const brotherQLHeadDots = 720
const brotherQLRowBytes = brotherQLHeadDots / 8 // 90 bytes

// EncodeBrotherQL encodes a rendered 1-bit monochrome label into Brother QL 720-dot
// raster wire format (QL-720NW, QL-810W, QL-820NWB, etc.).
func EncodeBrotherQL(r *RenderedLabel) ([]byte, error) {
	if r.Media.WidthMM > 65 {
		return nil, fmt.Errorf("label width (%.1f mm) exceeds Brother QL 62mm printhead", r.Media.WidthMM)
	}

	var buf bytes.Buffer
	// 1. Invalidate (200 zero bytes) + Initialize (ESC @).
	buf.Write(make([]byte, 200))
	buf.Write([]byte{0x1B, 0x40})

	// 2. Switch dynamic command mode to raster (ESC i a 01).
	buf.Write([]byte{0x1B, 0x69, 0x61, 0x01})

	// 3. Print information command (ESC i z).
	widthByte := byte(math.Round(r.Media.WidthMM))
	var kindByte, lengthByte byte
	if r.Media.MediaType == MediaTypeContinuous {
		kindByte = 0x0A
		lengthByte = 0x00
	} else {
		kindByte = 0x0B
		lengthByte = byte(math.Round(r.Media.HeightMM))
	}
	var info [13]byte
	info[0] = 0x1B
	info[1] = 0x69
	info[2] = 0x7A
	info[3] = 0x86 // valid flags: media type + width + length + print quality
	info[4] = kindByte
	info[5] = widthByte
	info[6] = lengthByte
	binary.LittleEndian.PutUint32(info[7:11], uint32(r.HeightDots))
	info[11] = 0x00 // starting page
	info[12] = 0x00
	buf.Write(info[:])

	// 4. Various mode: auto-cut enabled (ESC i M 0x40).
	buf.Write([]byte{0x1B, 0x69, 0x4D, 0x40})
	// 5. Cut every 1 label (ESC i A 0x01).
	buf.Write([]byte{0x1B, 0x69, 0x41, 0x01})
	// 6. Expanded mode: cut at end (ESC i K 0x08).
	buf.Write([]byte{0x1B, 0x69, 0x4B, 0x08})
	// 7. Margin amount (ESC i d n1 n2): 0 for die-cut, 35 dots for continuous.
	margin := uint16(0)
	if r.Media.MediaType == MediaTypeContinuous {
		margin = 35
	}
	buf.Write([]byte{0x1B, 0x69, 0x64, byte(margin & 0xFF), byte(margin >> 8)})

	// 8. Raster graphics lines: center label horizontally in 720-dot head, mirrored.
	leftOffset := (brotherQLHeadDots - r.WidthDots) / 2
	var rowBuf [brotherQLRowBytes]byte
	for y := 0; y < r.HeightDots; y++ {
		for i := range rowBuf {
			rowBuf[i] = 0
		}
		for x := 0; x < r.WidthDots; x++ {
			if r.Bitmap.GrayAt(x, y).Y < 128 {
				// Mirror horizontally onto the 720-dot head (pin 0 is rightmost).
				headBit := brotherQLHeadDots - 1 - (leftOffset + x)
				if headBit >= 0 && headBit < brotherQLHeadDots {
					rowBuf[headBit/8] |= 1 << (7 - uint(headBit%8))
				}
			}
		}
		buf.Write([]byte{'g', 0x00, brotherQLRowBytes})
		buf.Write(rowBuf[:])
	}

	// 9. Print with feeding (0x1A).
	buf.WriteByte(0x1A)
	return buf.Bytes(), nil
}

const defaultIPPInterJobDelay = 250 * time.Millisecond

var defaultIPPRetryDelays = []time.Duration{
	500 * time.Millisecond,
	1500 * time.Millisecond,
}

// IPPDriver submits ZPL or PDF jobs over IPP using goipp.
type IPPDriver struct {
	HTTPClient    *http.Client
	Format        string          // "zpl" or "pdf"
	InterJobDelay time.Duration   // Delay between consecutive jobs in a batch (0 = no delay)
	RetryDelays   []time.Duration // Backoff delays for transient IPP errors (nil = defaultIPPRetryDelays, empty = no retries)
}

func (d *IPPDriver) interJobDelay() time.Duration {
	if d.InterJobDelay > 0 {
		return d.InterJobDelay
	}
	return 0
}

func (d *IPPDriver) retryDelays() []time.Duration {
	if d.RetryDelays != nil {
		return d.RetryDelays
	}
	return defaultIPPRetryDelays
}

func isRetryableIPPStatus(status goipp.Status) bool {
	return status == goipp.StatusErrorBusy ||
		status == goipp.StatusErrorServiceUnavailable ||
		status == goipp.StatusErrorTemporary
}

func (d *IPPDriver) client() *http.Client {
	if d.HTTPClient != nil {
		return d.HTTPClient
	}
	baseTransport, ok := http.DefaultTransport.(*http.Transport)
	var transport *http.Transport
	if ok {
		transport = baseTransport.Clone()
	} else {
		transport = &http.Transport{}
	}
	transport.DialContext = safePrinterDialContext
	return &http.Client{
		Timeout:   8 * time.Second,
		Transport: transport,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
}

// safePrinterDialContext resolves the target host, verifies every resolved IP with
// ValidatePrinterIP (preventing DNS rebinding to cloud metadata or link-local addresses),
// and dials the validated IP literal directly.
func safePrinterDialContext(ctx context.Context, network, addr string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return nil, fmt.Errorf("invalid printer address %q: %w", addr, err)
	}
	dialer := &net.Dialer{Timeout: 5 * time.Second}
	if ip := net.ParseIP(host); ip != nil {
		if err := ValidatePrinterIP(ip); err != nil {
			return nil, err
		}
		return dialer.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
	}

	ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil {
		return nil, err
	}
	if len(ips) == 0 {
		return nil, fmt.Errorf("no IP addresses resolved for %q", host)
	}
	for _, ipAddr := range ips {
		if err := ValidatePrinterIP(ipAddr.IP); err != nil {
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

func (d *IPPDriver) Print(ctx context.Context, cfg PrinterConfig, label *RenderedLabel) error {
	endpoint, err := NormalizeIPPEndpoint(cfg.Endpoint)
	if err != nil {
		return fmt.Errorf("invalid ipp printer endpoint %q: %w", cfg.Endpoint, err)
	}

	var (
		docFormat string
		payload   []byte
	)
	if d.Format == "pdf" || cfg.Driver == DriverIPPPDF {
		docFormat = "application/pdf"
		payload, err = label.PDF()
		if err != nil {
			return fmt.Errorf("encode ipp pdf: %w", err)
		}
	} else {
		docFormat = "application/vnd.zebra-zpl"
		payload = EncodeZPL(label)
	}

	req := goipp.NewRequest(goipp.DefaultVersion, goipp.OpPrintJob, 1)
	req.Operation.Add(goipp.MakeAttribute("attributes-charset", goipp.TagCharset, goipp.String("utf-8")))
	req.Operation.Add(goipp.MakeAttribute("attributes-natural-language", goipp.TagLanguage, goipp.String("en-US")))
	req.Operation.Add(goipp.MakeAttribute("printer-uri", goipp.TagURI, goipp.String(endpoint)))
	req.Operation.Add(goipp.MakeAttribute("document-format", goipp.TagMimeType, goipp.String(docFormat)))
	req.Job.Add(makeAttrCollection("media-col",
		goipp.MakeAttribute("media-left-margin", goipp.TagInteger, goipp.Integer(0)),
		goipp.MakeAttribute("media-right-margin", goipp.TagInteger, goipp.Integer(0)),
		goipp.MakeAttribute("media-top-margin", goipp.TagInteger, goipp.Integer(0)),
		goipp.MakeAttribute("media-bottom-margin", goipp.TagInteger, goipp.Integer(0)),
	))

	var buf bytes.Buffer
	if err := req.Encode(&buf); err != nil {
		return fmt.Errorf("encode ipp request: %w", err)
	}
	buf.Write(payload)
	reqBytes := buf.Bytes()

	delays := d.retryDelays()
	var lastErr error
	for attempt := 0; attempt <= len(delays); attempt++ {
		if attempt > 0 {
			timer := time.NewTimer(delays[attempt-1])
			select {
			case <-ctx.Done():
				timer.Stop()
				return ctx.Err()
			case <-timer.C:
			}
		}

		err, retryable := d.sendPrintJobOnce(ctx, endpoint, reqBytes)
		if err == nil {
			return nil
		}
		lastErr = err
		if !retryable || ctx.Err() != nil {
			return err
		}
	}
	return lastErr
}

func (d *IPPDriver) sendPrintJobOnce(ctx context.Context, endpoint string, reqBytes []byte) (err error, retryable bool) {
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(reqBytes))
	if err != nil {
		return fmt.Errorf("create ipp http request: %w", err), false
	}
	httpReq.Header.Set("Content-Type", goipp.ContentType)

	resp, err := d.client().Do(httpReq)
	if err != nil {
		return fmt.Errorf("send ipp print job: %w", err), ctx.Err() == nil
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusServiceUnavailable || resp.StatusCode == http.StatusTooManyRequests {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return fmt.Errorf("printer returned status %s", resp.Status), true
	}
	if resp.StatusCode != http.StatusOK {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return fmt.Errorf("printer returned status %s", resp.Status), false
	}
	respBytes, err := io.ReadAll(io.LimitReader(resp.Body, 64*1024))
	if err != nil {
		return fmt.Errorf("read ipp response: %w", err), ctx.Err() == nil
	}
	if len(respBytes) > 0 {
		var respMsg goipp.Message
		if decErr := respMsg.DecodeBytes(respBytes); decErr != nil {
			return fmt.Errorf("decode ipp response: %w", decErr), false
		}
		status := goipp.Status(respMsg.Code)
		if status >= goipp.StatusErrorBadRequest {
			msg := ""
			for _, attr := range respMsg.Operation {
				if attr.Name == "status-message" && len(attr.Values) > 0 {
					msg = fmt.Sprintf("%v", attr.Values[0].V)
					break
				}
			}
			var ippErr error
			if msg != "" {
				ippErr = fmt.Errorf("ipp print-job failed (%s): %s", status, msg)
			} else {
				ippErr = fmt.Errorf("ipp print-job failed (%s)", status)
			}
			return ippErr, isRetryableIPPStatus(status)
		}
	}
	return nil, false
}

func (d *IPPDriver) MediaReady(ctx context.Context, endpoint string) (string, error) {
	normalized, err := NormalizeIPPEndpoint(endpoint)
	if err != nil {
		return "", fmt.Errorf("invalid ipp printer endpoint %q: %w", endpoint, err)
	}

	m := goipp.NewRequest(goipp.DefaultVersion, goipp.OpGetPrinterAttributes, 1)
	m.Operation.Add(goipp.MakeAttribute("attributes-charset", goipp.TagCharset, goipp.String("utf-8")))
	m.Operation.Add(goipp.MakeAttribute("attributes-natural-language", goipp.TagLanguage, goipp.String("en-US")))
	m.Operation.Add(goipp.MakeAttribute("printer-uri", goipp.TagURI, goipp.String(normalized)))
	m.Operation.Add(goipp.MakeAttribute("requested-attributes", goipp.TagKeyword, goipp.String("media-ready")))

	encoded, err := m.EncodeBytes()
	if err != nil {
		return "", err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, normalized, bytes.NewReader(encoded))
	if err != nil {
		return "", err
	}
	httpReq.Header.Set("Content-Type", goipp.ContentType)

	resp, err := d.client().Do(httpReq)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("printer returned status %s", resp.Status)
	}

	var respMsg goipp.Message
	if err := respMsg.Decode(io.LimitReader(resp.Body, 64*1024)); err != nil {
		return "", err
	}
	for _, group := range respMsg.Groups {
		for _, attr := range group.Attrs {
			if attr.Name == "media-ready" && len(attr.Values) > 0 {
				return fmt.Sprintf("%v", attr.Values[0].V), nil
			}
		}
	}
	return "", nil
}

func makeAttrCollection(name string, member1 goipp.Attribute, members ...goipp.Attribute) goipp.Attribute {
	col := make(goipp.Collection, len(members)+1)
	col[0] = member1
	copy(col[1:], members)
	return goipp.MakeAttribute(name, goipp.TagBeginCollection, col)
}

// RawTCPDriver encodes and writes label bytes directly to a raw TCP (:9100) printer.
type RawTCPDriver struct {
	Timeout     time.Duration
	DialContext func(ctx context.Context, network, addr string) (net.Conn, error)
	Protocol    string // "zpl", "brother_ql", "tspl"
}

func (d *RawTCPDriver) Print(ctx context.Context, cfg PrinterConfig, label *RenderedLabel) error {
	addr, err := NormalizeRawTCPEndpoint(cfg.Endpoint)
	if err != nil {
		return fmt.Errorf("invalid raw tcp printer endpoint %q: %w", cfg.Endpoint, err)
	}

	proto := d.Protocol
	if proto == "" {
		switch cfg.Driver {
		case DriverBrotherQLTCP:
			proto = "brother_ql"
		case DriverTSPLTCP:
			proto = "tspl"
		default:
			proto = "zpl"
		}
	}

	var wire []byte
	switch proto {
	case "brother_ql":
		wire, err = EncodeBrotherQL(label)
		if err != nil {
			return err
		}
	case "tspl":
		wire = EncodeTSPL(label)
	default:
		wire = EncodeZPL(label)
	}

	timeout := d.Timeout
	if timeout <= 0 {
		timeout = 5 * time.Second
	}
	dialFn := d.DialContext
	if dialFn == nil {
		dialFn = func(dialCtx context.Context, network, address string) (net.Conn, error) {
			tCtx, cancel := context.WithTimeout(dialCtx, timeout)
			defer cancel()
			return safePrinterDialContext(tCtx, network, address)
		}
	}
	conn, err := dialFn(ctx, "tcp", addr)
	if err != nil {
		return fmt.Errorf("connect raw tcp printer %s: %w", addr, err)
	}
	defer conn.Close()

	_ = conn.SetWriteDeadline(time.Now().Add(timeout))
	if _, err := conn.Write(wire); err != nil {
		return fmt.Errorf("write %s to %s: %w", proto, addr, err)
	}
	return nil
}

func (d *RawTCPDriver) MediaReady(_ context.Context, _ string) (string, error) {
	return "", nil
}

// BrowserPDFDriver is a client-side PDF printer driver; server-side Print is a no-op.
type BrowserPDFDriver struct{}

func (d *BrowserPDFDriver) Print(_ context.Context, _ PrinterConfig, _ *RenderedLabel) error {
	return nil
}

func (d *BrowserPDFDriver) MediaReady(_ context.Context, _ string) (string, error) {
	return "", nil
}
