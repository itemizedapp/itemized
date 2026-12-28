package printer

import (
	"bytes"
	"compress/zlib"
	"context"
	"encoding/base64"
	"fmt"
	"image"
	"image/png"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/OpenPrinting/goipp"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestDefaultTemplatesAndValidation(t *testing.T) {
	for _, et := range []string{EntityItem, EntityProduct, EntityLocation} {
		raw, err := DefaultTemplate(et)
		if err != nil {
			t.Fatalf("DefaultTemplate(%q) failed: %v", et, err)
		}
		tmpl, err := ParseAndValidateTemplate(raw)
		if err != nil {
			t.Fatalf("ParseAndValidateTemplate(%q) failed: %v", et, err)
		}
		if tmpl.Version != 1 || len(tmpl.Fields) == 0 {
			t.Fatalf("unexpected default template for %q: %+v", et, tmpl)
		}
	}

	if _, err := DefaultTemplate("unknown"); err == nil {
		t.Fatalf("expected error for unknown entity type")
	}

	invalidCases := []string{
		`not json`,
		`{"version":2,"qr":{"enabled":true,"position":"middle_left","size":"md"},"fields":[{"field":"product_name","enabled":true}]}`,
		`{"version":1,"qr":{"enabled":true,"position":"diagonal","size":"md"},"fields":[{"field":"product_name","enabled":true}]}`,
		`{"version":1,"qr":{"enabled":true,"position":"middle_left","size":"md"},"fields":[]}`,
		`{"version":1,"qr":{"enabled":true,"position":"middle_left","size":"md"},"fields":[{"field":"bogus","enabled":true}]}`,
		`{"version":1,"qr":{"enabled":true,"position":"middle_left","size":"md"},"fields":[{"field":"product_name","enabled":true,"position":"sideways"}]}`,
		`{"version":1,"qr":{"enabled":true,"position":"middle_left","size":"md"},"fields":[{"field":"product_name","enabled":true,"align":"justify"}]}`,
		`{"version":1,"padding_mm":99,"qr":{"enabled":true,"position":"middle_left","size":"md"},"fields":[{"field":"product_name","enabled":true}]}`,
		`{"version":1,"unknown_key":true,"fields":[{"field":"product_name","enabled":true}]}`,
	}
	for _, raw := range invalidCases {
		if _, err := ParseAndValidateTemplate(raw); err == nil {
			t.Errorf("expected validation error for %s", raw)
		}
	}

	// Verify default item, product, and location templates match expected 3x3 anchor layouts.
	itemTmpl, err := DefaultTemplateStruct(EntityItem)
	if err != nil {
		t.Fatalf("DefaultTemplateStruct(item): %v", err)
	}
	if !itemTmpl.QR.Enabled || itemTmpl.QR.Position != PosMiddleLeft || itemTmpl.QR.Size != QRSizeSmall {
		t.Fatalf("expected item QR sm at middle_left, got %+v", itemTmpl.QR)
	}
	if itemTmpl.Fields[0].Field != FieldProductName || itemTmpl.Fields[0].Position != PosMiddleRight || itemTmpl.Fields[0].Align != AlignLeft || itemTmpl.Fields[0].Size != FontSizeMD || !itemTmpl.Fields[0].Bold {
		t.Fatalf("expected product_name at middle_right md bold left-aligned, got %+v", itemTmpl.Fields[0])
	}
	if itemTmpl.Fields[1].Field != FieldItemName || itemTmpl.Fields[1].Position != PosMiddleRight || itemTmpl.Fields[1].Align != AlignLeft || itemTmpl.Fields[1].Size != FontSizeSM || itemTmpl.Fields[1].Bold || itemTmpl.Fields[1].Icon != IconNone || itemTmpl.Fields[1].MaxLines != 2 {
		t.Fatalf("expected item_name at middle_right sm non-bold none max_lines=2 left-aligned, got %+v", itemTmpl.Fields[1])
	}
	if itemTmpl.Fields[2].Field != FieldDueDate || itemTmpl.Fields[2].Position != PosMiddleRight || itemTmpl.Fields[2].Align != AlignLeft || itemTmpl.Fields[2].Size != FontSizeSM || itemTmpl.Fields[2].Icon != IconHourglass {
		t.Fatalf("expected due_date at middle_right sm hourglass left-aligned, got %+v", itemTmpl.Fields[2])
	}

	locTmpl, err := DefaultTemplateStruct(EntityLocation)
	if err != nil {
		t.Fatalf("DefaultTemplateStruct(location): %v", err)
	}
	if locTmpl.Fields[0].Field != FieldLocationName || locTmpl.Fields[0].Position != PosMiddleRight ||
		locTmpl.Fields[1].Field != FieldParentLocationName || locTmpl.Fields[1].Icon != IconPin {
		t.Fatalf("unexpected default location template: %+v", locTmpl.Fields)
	}
}

func TestParseMediaReady(t *testing.T) {
	tests := []struct {
		in   string
		w, h float64
		ok   bool
	}{
		{"na_label_2.25x1.25in", 57.15, 31.75, true},
		{"om_label_62x29mm", 62, 29, true},
		{"oe_address-label_1.125x3.5in", 28.575, 88.9, true},
		{"unknown-media", 0, 0, false},
	}
	for _, tc := range tests {
		w, h, ok := ParseMediaReady(tc.in)
		if ok != tc.ok {
			t.Errorf("ParseMediaReady(%q) ok=%v, want %v", tc.in, ok, tc.ok)
			continue
		}
		if ok && (w < tc.w-0.05 || w > tc.w+0.05 || h < tc.h-0.05 || h > tc.h+0.05) {
			t.Errorf("ParseMediaReady(%q) = (%v, %v), want (%v, %v)", tc.in, w, h, tc.w, tc.h)
		}
	}
}

func TestRenderBitmapResponsiveLayoutAndPNG(t *testing.T) {
	svc := NewService()
	payload := LabelPayload{
		EntityType:  EntityItem,
		ItemID:      42,
		ProductName: "Organic Whole Milk 1 Gallon",
		Barcode:     "https://itemized.local/go/i/42",
		DueOnDate:   "2026-07-01",
		IsFreezer:   true,
	}

	// Landscape 62x29mm @ 300 DPI with default item template (QR middle_left, title top_right, due bottom_right).
	land, err := svc.Render(EntityItem, "", payload, MediaSpec{
		WidthMM: 62, HeightMM: 29, DPI: 300, MediaType: MediaTypeDieCut,
	})
	if err != nil {
		t.Fatalf("Render landscape failed: %v", err)
	}
	if land.QRRect.Empty() || land.QRRect.Min.X > land.WidthDots/4 {
		t.Fatalf("expected QR anchored on left side, got QRRect=%v in %dx%d", land.QRRect, land.WidthDots, land.HeightDots)
	}
	if land.WidthDots < 720 || land.WidthDots > 740 || land.HeightDots < 335 || land.HeightDots > 350 {
		t.Fatalf("unexpected landscape pixel dimensions: %dx%d", land.WidthDots, land.HeightDots)
	}

	// Verify strict 1-bit monochrome (only 0 or 255) and both black & white pixels exist.
	var blacks, whites int
	for _, px := range land.Bitmap.Pix {
		if px == 0 {
			blacks++
		} else if px == 255 {
			whites++
		} else {
			t.Fatalf("non-monochrome pixel value %d found", px)
		}
	}
	if blacks == 0 || whites == 0 {
		t.Fatalf("expected both black and white pixels, got blacks=%d whites=%d", blacks, whites)
	}

	// Verify PNG preview encodes and decodes cleanly.
	pngBytes, err := land.PNG()
	if err != nil {
		t.Fatalf("PNG encode failed: %v", err)
	}
	img, err := png.Decode(bytes.NewReader(pngBytes))
	if err != nil {
		t.Fatalf("PNG decode failed: %v", err)
	}
	if img.Bounds().Dx() != land.WidthDots || img.Bounds().Dy() != land.HeightDots {
		t.Fatalf("PNG bounds %v != bitmap %dx%d", img.Bounds(), land.WidthDots, land.HeightDots)
	}

	// Verify QR at top_center and stacked fields at bottom_center with center alignment on a 40x40mm square label.
	sqJSON := `{"version":1,"padding_mm":2,"qr":{"enabled":true,"position":"top_center","size":"md"},"fields":[` +
		`{"field":"product_name","enabled":true,"position":"bottom_center","align":"center","size":"md","bold":true,"max_lines":2},` +
		`{"field":"due_date","enabled":true,"position":"bottom_center","align":"center","size":"sm","max_lines":1}]}`
	sq, err := svc.Render(EntityItem, sqJSON, payload, MediaSpec{
		WidthMM: 40, HeightMM: 40, DPI: 203, MediaType: MediaTypeDieCut,
	})
	if err != nil {
		t.Fatalf("Render square failed: %v", err)
	}
	if sq.QRRect.Empty() || sq.QRRect.Min.Y > sq.HeightDots/4 {
		t.Fatalf("expected QR anchored at top_center, got QRRect=%v in %dx%d", sq.QRRect, sq.WidthDots, sq.HeightDots)
	}
	assertDisjointRects(t, "default item landscape", land.ElementRects)
	assertDisjointRects(t, "square top_center qr", sq.ElementRects)

	// Verify no-QR multi-row layout (top_left + middle_right) has strictly disjoint bounds.
	noQRJSON := `{"version":1,"padding_mm":2,"qr":{"enabled":false,"position":"middle_left","size":"md"},"fields":[` +
		`{"field":"product_name","enabled":true,"position":"top_left","align":"left","size":"lg","bold":true,"max_lines":3},` +
		`{"field":"due_date","enabled":true,"position":"middle_right","align":"right","size":"sm","icon":"hourglass","max_lines":1}]}`
	noQR, err := svc.Render(EntityItem, noQRJSON, payload, MediaSpec{
		WidthMM: 57.15, HeightMM: 31.75, DPI: 300, MediaType: MediaTypeDieCut,
	})
	if err != nil {
		t.Fatalf("Render noQR failed: %v", err)
	}
	assertDisjointRects(t, "no-qr top_left + middle_right", noQR.ElementRects)
}

func TestRenderItemNameLayoutAndEmptySkip(t *testing.T) {
	svc := NewService()
	media := MediaSpec{WidthMM: 62, HeightMM: 29, DPI: 300, MediaType: MediaTypeDieCut}

	unnamed, err := svc.Render(EntityItem, "", LabelPayload{
		EntityType:  EntityItem,
		ItemID:      1,
		ProductName: "Leftovers",
		Barcode:     "https://itemized.local/go/i/1",
		DueOnDate:   "2026-07-01",
	}, media)
	if err != nil {
		t.Fatalf("Render unnamed failed: %v", err)
	}

	// Compare against a template that only has product_name and due_date (no item_name field) to ensure zero vertical gap.
	twoFieldJSON := `{"version":1,"padding_mm":2,"qr":{"enabled":true,"position":"middle_left","size":"sm"},"fields":[` +
		`{"field":"product_name","enabled":true,"position":"middle_right","align":"left","size":"md","bold":true,"max_lines":3,"icon":"none"},` +
		`{"field":"due_date","enabled":true,"position":"middle_right","align":"left","size":"sm","bold":false,"max_lines":1,"icon":"hourglass","date_format":"2006-01-02"}]}`
	twoField, err := svc.Render(EntityItem, twoFieldJSON, LabelPayload{
		EntityType:  EntityItem,
		ItemID:      1,
		ProductName: "Leftovers",
		Barcode:     "https://itemized.local/go/i/1",
		DueOnDate:   "2026-07-01",
	}, media)
	if err != nil {
		t.Fatalf("Render twoField failed: %v", err)
	}
	if unnamed.ElementRects[PosMiddleRight] != twoField.ElementRects[PosMiddleRight] {
		t.Fatalf("expected identical middle_right rect when item_name is empty (%v vs %v)", unnamed.ElementRects[PosMiddleRight], twoField.ElementRects[PosMiddleRight])
	}
	if !bytes.Equal(unnamed.Bitmap.Pix, twoField.Bitmap.Pix) {
		t.Fatalf("expected byte-for-byte identical bitmap when item_name is empty")
	}

	named, err := svc.Render(EntityItem, "", LabelPayload{
		EntityType:  EntityItem,
		ItemID:      2,
		ProductName: "Leftovers",
		ItemName:    "Chicken Tortilla Soup",
		Barcode:     "https://itemized.local/go/i/2",
		DueOnDate:   "2026-07-01",
	}, media)
	if err != nil {
		t.Fatalf("Render named failed: %v", err)
	}
	assertDisjointRects(t, "named default item", named.ElementRects)
	if named.ElementRects[PosMiddleRight].Dy() <= unnamed.ElementRects[PosMiddleRight].Dy() {
		t.Fatalf("expected named item block height (%d) > unnamed (%d)", named.ElementRects[PosMiddleRight].Dy(), unnamed.ElementRects[PosMiddleRight].Dy())
	}
	if bytes.Equal(named.Bitmap.Pix, unnamed.Bitmap.Pix) {
		t.Fatalf("expected named bitmap to differ from unnamed bitmap")
	}

	if got := resolveFieldValue(TemplateField{Field: FieldItemName}, LabelPayload{ItemName: "Chicken Tortilla Soup"}); got != "Chicken Tortilla Soup" {
		t.Fatalf("resolveFieldValue(item_name) = %q, want Chicken Tortilla Soup", got)
	}
	if got := resolveFieldValue(TemplateField{Field: FieldItemName}, LabelPayload{}); got != "" {
		t.Fatalf("resolveFieldValue(empty item_name) = %q, want empty string", got)
	}
}

func assertDisjointRects(t *testing.T, label string, rects map[string]image.Rectangle) {
	t.Helper()
	keys := make([]string, 0, len(rects))
	for k := range rects {
		keys = append(keys, k)
	}
	for i := 0; i < len(keys); i++ {
		for j := i + 1; j < len(keys); j++ {
			a, b := rects[keys[i]], rects[keys[j]]
			if a.Overlaps(b) {
				t.Fatalf("%s: elements %q (%v) and %q (%v) overlap", label, keys[i], a, keys[j], b)
			}
		}
	}
}

func TestPDFEncoding(t *testing.T) {
	svc := NewService()
	rendered, err := svc.Render(EntityProduct, "", LabelPayload{
		EntityType:   EntityProduct,
		ProductName:  "Olive Oil",
		CategoryName: "Pantry",
		Barcode:      "https://itemized.local/go/p/7",
	}, MediaSpec{WidthMM: 57.15, HeightMM: 31.75, DPI: 300, MediaType: MediaTypeDieCut})
	if err != nil {
		t.Fatalf("Render failed: %v", err)
	}

	pdfBytes, err := rendered.PDF()
	if err != nil {
		t.Fatalf("PDF encode failed: %v", err)
	}
	pdfStr := string(pdfBytes)
	if !strings.HasPrefix(pdfStr, "%PDF-1.4\n") {
		t.Fatalf("missing PDF 1.4 header")
	}
	if !strings.Contains(pdfStr, "/MediaBox [0 0 162.0000 90.0000]") {
		t.Fatalf("expected exact 2.25x1.25in MediaBox [0 0 162 90], got:\n%s", pdfStr[:min(len(pdfStr), 500)])
	}
	if !strings.Contains(pdfStr, "/Filter /FlateDecode") || !strings.HasSuffix(pdfStr, "%%EOF\n") {
		t.Fatalf("PDF missing FlateDecode or EOF trailer")
	}

	// Multi-page PDF (3 labels -> 1 label per page).
	multiBytes, err := EncodeMultiPagePDF([]*RenderedLabel{rendered, rendered, rendered})
	if err != nil {
		t.Fatalf("EncodeMultiPagePDF failed: %v", err)
	}
	multiStr := string(multiBytes)
	if !strings.Contains(multiStr, "/Kids [3 0 R 6 0 R 9 0 R] /Count 3") {
		t.Fatalf("expected 3-page PDF /Kids and /Count 3, got:\n%s", multiStr[:min(len(multiStr), 400)])
	}
	if strings.Count(multiStr, "/MediaBox [0 0 162.0000 90.0000]") != 3 {
		t.Fatalf("expected 3 exact MediaBox entries")
	}
	if !strings.Contains(multiStr, "xref\n0 12\n") {
		t.Fatalf("expected xref table with 12 entries")
	}
	if _, err := EncodeMultiPagePDF(nil); err == nil {
		t.Fatalf("expected error for empty labels slice")
	}
}

func TestDriversZPLIPPPDFBrotherQLTSPLAndBrowser(t *testing.T) {
	svc := NewService()
	payload := LabelPayload{
		EntityType:  EntityItem,
		ItemID:      42,
		ProductName: "Milk, Whole",
		Barcode:     "https://itemized.local/go/i/42",
		DueOnDate:   "2026-07-01",
	}

	// 1. Raw TCP ZPL (^GFA).
	gotZPL := runTCPDriverTest(t, svc, DriverRawTCPZPL, PrinterConfig{
		Driver: DriverRawTCPZPL, Endpoint: "192.168.1.50", Enabled: true,
		LabelWidthMM: 57.15, LabelHeightMM: 31.75, DPI: 203, MediaType: MediaTypeDieCut,
	}, payload)
	if !strings.Contains(string(gotZPL), "^XA") || !strings.Contains(string(gotZPL), "^GFA,") || !strings.Contains(string(gotZPL), "^XZ") {
		t.Fatalf("unexpected ZPL ^GFA payload prefix: %q", string(gotZPL[:min(len(gotZPL), 120)]))
	}

	// 2. IPP ZPL with auto_detect_media via media-ready.
	var ippZPLBody []byte
	var ippCalls int
	svc.RegisterDriver(DriverIPPZPL, &IPPDriver{
		Format: "zpl",
		HTTPClient: &http.Client{
			Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
				ippCalls++
				b, _ := io.ReadAll(r.Body)
				if ippCalls == 1 {
					// Return IPP Get-Printer-Attributes response with media-ready = 50x25mm.
					respMsg := goipp.NewResponse(goipp.DefaultVersion, goipp.StatusOk, 1)
					respMsg.Printer.Add(goipp.MakeAttribute("media-ready", goipp.TagKeyword, goipp.String("om_label_50x25mm")))
					enc, _ := respMsg.EncodeBytes()
					return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(bytes.NewReader(enc))}, nil
				}
				ippZPLBody = b
				return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(""))}, nil
			}),
		},
	})
	err := svc.Print(context.Background(), PrinterConfig{
		Driver: DriverIPPZPL, Endpoint: "http://printer.local:631/ipp/print", Enabled: true,
		LabelWidthMM: 57.15, LabelHeightMM: 31.75, DPI: 300, MediaType: MediaTypeDieCut, AutoDetectMedia: true,
	}, EntityItem, "", payload)
	if err != nil {
		t.Fatalf("IPP ZPL Print failed: %v", err)
	}
	// 50x25mm @ 300 DPI = 591x295 dots -> rowBytes=74, totalBytes=21830.
	if ippCalls != 2 || !bytes.Contains(ippZPLBody, []byte("application/vnd.zebra-zpl")) || !bytes.Contains(ippZPLBody, []byte("^GFA,21830,21830,74,")) {
		t.Fatalf("expected IPP ZPL with auto-detected 50x25mm (^GFA,21830,21830,74,), calls=%d", ippCalls)
	}
	if bytes.Contains(ippZPLBody, []byte("^PW")) || bytes.Contains(ippZPLBody, []byte("^LL")) {
		t.Fatalf("expected ^PW/^LL omitted for ZSB compatibility")
	}

	// Verify IPP Print-Job error status inside HTTP 200 response is surfaced as an error.
	svc.RegisterDriver(DriverIPPZPL, &IPPDriver{
		Format: "zpl",
		HTTPClient: &http.Client{
			Transport: roundTripFunc(func(_ *http.Request) (*http.Response, error) {
				errMsg := goipp.NewResponse(goipp.DefaultVersion, goipp.StatusErrorDocumentFormatNotSupported, 1)
				errMsg.Operation.Add(goipp.MakeAttribute("status-message", goipp.TagText, goipp.String("unsupported format")))
				enc, _ := errMsg.EncodeBytes()
				return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(bytes.NewReader(enc))}, nil
			}),
		},
	})
	if err := svc.Print(context.Background(), PrinterConfig{
		Driver: DriverIPPZPL, Endpoint: "http://printer.local:631/ipp/print", Enabled: true,
		LabelWidthMM: 57.15, LabelHeightMM: 31.75, DPI: 300, MediaType: MediaTypeDieCut,
	}, EntityItem, "", payload); err == nil || !strings.Contains(err.Error(), "unsupported format") {
		t.Fatalf("expected IPP error status to be surfaced, got: %v", err)
	}

	// 3. IPP PDF (CUPS / AirPrint).
	var ippPDFBody []byte
	svc.RegisterDriver(DriverIPPPDF, &IPPDriver{
		Format: "pdf",
		HTTPClient: &http.Client{
			Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
				ippPDFBody, _ = io.ReadAll(r.Body)
				return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(""))}, nil
			}),
		},
	})
	err = svc.Print(context.Background(), PrinterConfig{
		Driver: DriverIPPPDF, Endpoint: "http://cups.local:631/printers/dymo", Enabled: true,
		LabelWidthMM: 57.15, LabelHeightMM: 31.75, DPI: 300, MediaType: MediaTypeDieCut,
	}, EntityItem, "", payload)
	if err != nil {
		t.Fatalf("IPP PDF Print failed: %v", err)
	}
	if !bytes.Contains(ippPDFBody, []byte("application/pdf")) || !bytes.Contains(ippPDFBody, []byte("%PDF-1.4")) {
		t.Fatalf("expected IPP PDF print job payload")
	}

	// 4. Brother QL TCP raster (62x29mm DK-1209 die-cut @ 300 DPI).
	gotQL := runTCPDriverTest(t, svc, DriverBrotherQLTCP, PrinterConfig{
		Driver: DriverBrotherQLTCP, Endpoint: "http://192.168.1.60", Enabled: true,
		LabelWidthMM: 62, LabelHeightMM: 29, DPI: 300, MediaType: MediaTypeDieCut,
	}, payload)
	if len(gotQL) < 250 {
		t.Fatalf("Brother QL payload too short: %d bytes", len(gotQL))
	}
	// Check 200-byte invalidate + ESC @ + ESC i a 01 + ESC i z + raster line header + 0x1A.
	if !bytes.Equal(gotQL[:200], make([]byte, 200)) {
		t.Fatalf("Brother QL missing 200-byte invalidate header")
	}
	if !bytes.Contains(gotQL, []byte{0x1B, 0x40, 0x1B, 0x69, 0x61, 0x01}) {
		t.Fatalf("Brother QL missing init/raster mode sequence")
	}
	if !bytes.Contains(gotQL, []byte{'g', 0x00, 90}) || gotQL[len(gotQL)-1] != 0x1A {
		t.Fatalf("Brother QL missing 90-byte raster frames or 0x1A print terminator")
	}

	// 5. TSPL TCP BITMAP.
	gotTSPL := runTCPDriverTest(t, svc, DriverTSPLTCP, PrinterConfig{
		Driver: DriverTSPLTCP, Endpoint: "192.168.1.70:9100", Enabled: true,
		LabelWidthMM: 50, LabelHeightMM: 25, DPI: 203, MediaType: MediaTypeDieCut,
	}, payload)
	if !bytes.Contains(gotTSPL, []byte("SIZE 50.00 mm, 25.00 mm\r\n")) ||
		!bytes.Contains(gotTSPL, []byte("GAP 2 mm, 0 mm\r\n")) ||
		!bytes.Contains(gotTSPL, []byte("BITMAP 0,0,")) ||
		!bytes.HasSuffix(gotTSPL, []byte("\r\nPRINT 1,1\r\n")) {
		t.Fatalf("unexpected TSPL payload header/footer")
	}

	// Verify TSPL bit polarity: all-white label should have 0xFF bitmap bytes.
	blank, err := svc.Render(EntityItem, `{"version":1,"qr":{"enabled":false,"position":"middle_left","size":"md"},"fields":[{"field":"custom_text","enabled":false,"position":"top_left","align":"left"}]}`, LabelPayload{}, MediaSpec{
		WidthMM: 10, HeightMM: 10, DPI: 203, MediaType: MediaTypeContinuous,
	})
	if err != nil {
		t.Fatalf("render blank failed: %v", err)
	}
	blankTSPL := EncodeTSPL(blank)
	if !bytes.Contains(blankTSPL, []byte("GAP 0 mm, 0 mm\r\n")) {
		t.Fatalf("expected GAP 0 mm for continuous media")
	}
	idx := bytes.Index(blankTSPL, []byte("BITMAP 0,0,"))
	if idx < 0 {
		t.Fatalf("missing BITMAP command")
	}
	after := blankTSPL[idx:]
	// Find 5th comma before raw bytes.
	commas := 0
	rawStart := -1
	for i, b := range after {
		if b == ',' {
			commas++
			if commas == 5 {
				rawStart = i + 1
				break
			}
		}
	}
	if rawStart < 0 || after[rawStart] != 0xFF {
		t.Fatalf("expected white pixel byte 0xFF in TSPL BITMAP, got %x", after[rawStart])
	}

	// 6. Browser PDF driver is registered and no-ops on server Print.
	if err := svc.Print(context.Background(), PrinterConfig{
		Driver: DriverBrowserPDF, Enabled: true,
		LabelWidthMM: 57.15, LabelHeightMM: 31.75, DPI: 300, MediaType: MediaTypeDieCut,
	}, EntityItem, "", payload); err != nil {
		t.Fatalf("BrowserPDF Print failed: %v", err)
	}
}

func runTCPDriverTest(t *testing.T, svc *Service, driver string, cfg PrinterConfig, payload LabelPayload) []byte {
	t.Helper()
	clientConn, serverConn := net.Pipe()
	received := make(chan []byte, 1)
	go func() {
		defer serverConn.Close()
		b, _ := io.ReadAll(serverConn)
		received <- b
	}()
	svc.RegisterDriver(driver, &RawTCPDriver{
		DialContext: func(_ context.Context, _, _ string) (net.Conn, error) {
			return clientConn, nil
		},
	})
	if err := svc.Print(context.Background(), cfg, EntityItem, "", payload); err != nil {
		t.Fatalf("%s Print failed: %v", driver, err)
	}
	return <-received
}

func TestNormalizeRawTCPEndpoint(t *testing.T) {
	valid := []struct {
		in   string
		want string
	}{
		{"192.168.1.102:9100", "192.168.1.102:9100"},
		{"192.168.1.102", "192.168.1.102:9100"},
		{"  192.168.1.102:9101  ", "192.168.1.102:9101"},
		{"192.168.1.102:9100/", "192.168.1.102:9100"},
		{"printer.local", "printer.local:9100"},
		{"http://192.168.1.102:9100", "192.168.1.102:9100"},
		{"http://192.168.1.102", "192.168.1.102:9100"},
		{"https://printer.local:9101/path?x=1", "printer.local:9101"},
		{"tcp://192.168.1.102:9100", "192.168.1.102:9100"},
		{"socket://192.168.1.102:9100/", "192.168.1.102:9100"},
		{"::1", "[::1]:9100"},
		{"[::1]", "[::1]:9100"},
		{"[::1]:9100", "[::1]:9100"},
		{"http://[::1]:9100", "[::1]:9100"},
	}
	for _, tc := range valid {
		got, err := NormalizeRawTCPEndpoint(tc.in)
		if err != nil {
			t.Errorf("NormalizeRawTCPEndpoint(%q) unexpected error: %v", tc.in, err)
			continue
		}
		if got != tc.want {
			t.Errorf("NormalizeRawTCPEndpoint(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}

	invalid := []string{
		"", "   ", "http://", "http://:9100", ":9100",
		"192.168.1.102:0", "192.168.1.102:99999", "192.168.1.102:abc",
		"http://192.168.1.102:99999", "http://192.168.1.102:abc",
		"192.168.1.102:9100:extra", "[::1", "bad host:9100",
	}
	for _, in := range invalid {
		if got, err := NormalizeRawTCPEndpoint(in); err == nil {
			t.Errorf("NormalizeRawTCPEndpoint(%q) = %q, want error", in, got)
		}
	}
}

func TestNormalizeIPPEndpointAndSSRFHardening(t *testing.T) {
	valid := []struct {
		in   string
		want string
	}{
		{"http://cups.local:631/printers/dymo", "http://cups.local:631/printers/dymo"},
		{"https://printer.local/ipp/print", "https://printer.local/ipp/print"},
		{"ipp://192.168.1.50/ipp/print", "http://192.168.1.50:631/ipp/print"},
		{"ipps://printer.local/ipp/print", "https://printer.local:631/ipp/print"},
		{"  IPP://192.168.1.50:8631/ipp/print  ", "http://192.168.1.50:8631/ipp/print"},
		{"http://[::1]:631/ipp/print", "http://[::1]:631/ipp/print"},
		{"http://127.0.0.1:631/printers/test", "http://127.0.0.1:631/printers/test"},
	}
	for _, tc := range valid {
		got, err := NormalizeIPPEndpoint(tc.in)
		if err != nil {
			t.Errorf("NormalizeIPPEndpoint(%q) unexpected error: %v", tc.in, err)
			continue
		}
		if got != tc.want {
			t.Errorf("NormalizeIPPEndpoint(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}

	invalid := []string{
		"",
		"   ",
		"192.168.1.50:631",
		"file:///etc/passwd",
		"ftp://192.168.1.50/ipp/print",
		"gopher://127.0.0.1:631/",
		"http://user:pass@192.168.1.50:631/ipp/print",
		"http://192.168.1.50:631/ipp/print#frag",
		"http://",
		"http://192.168.1.50:99999/ipp/print",
		"http://169.254.169.254/latest/meta-data/",
		"http://[fe80::1]:631/ipp/print",
		"http://[::ffff:169.254.169.254]/latest/meta-data/",
		"http://0.0.0.0:631/ipp/print",
		"http://[::]:631/ipp/print",
		"http://224.0.0.1:631/ipp/print",
	}
	for _, in := range invalid {
		if got, err := NormalizeIPPEndpoint(in); err == nil {
			t.Errorf("NormalizeIPPEndpoint(%q) = %q, want error", in, got)
		}
	}

	// Verify default IPPDriver client does not follow HTTP redirects.
	redirected := false
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		redirected = true
		w.WriteHeader(http.StatusOK)
	}))
	defer target.Close()

	redirector := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, target.URL, http.StatusFound)
	}))
	defer redirector.Close()

	drv := &IPPDriver{Format: "zpl"}
	if _, err := drv.MediaReady(context.Background(), redirector.URL); err == nil {
		t.Fatalf("expected MediaReady to reject 302 redirect")
	}
	if redirected {
		t.Fatalf("IPPDriver must not follow HTTP redirects")
	}
}

func TestRawTCPDriverNormalizesEndpointOnDial(t *testing.T) {
	var dialedAddr string
	clientConn, serverConn := net.Pipe()
	go func() {
		defer serverConn.Close()
		_, _ = io.ReadAll(serverConn)
	}()

	svc := NewService()
	rendered, err := svc.Render(EntityItem, "", LabelPayload{ProductName: "Test", Barcode: "https://example.com"}, MediaSpec{
		WidthMM: 57.15, HeightMM: 31.75, DPI: 203, MediaType: MediaTypeDieCut,
	})
	if err != nil {
		t.Fatalf("Render failed: %v", err)
	}

	drv := &RawTCPDriver{
		DialContext: func(_ context.Context, _, addr string) (net.Conn, error) {
			dialedAddr = addr
			return clientConn, nil
		},
	}
	if err := drv.Print(context.Background(), PrinterConfig{Driver: DriverRawTCPZPL, Endpoint: "http://192.168.1.102:9100"}, rendered); err != nil {
		t.Fatalf("RawTCPDriver.Print with URL endpoint failed: %v", err)
	}
	if dialedAddr != "192.168.1.102:9100" {
		t.Fatalf("dialed %q, want %q", dialedAddr, "192.168.1.102:9100")
	}

	if err := drv.Print(context.Background(), PrinterConfig{Driver: DriverRawTCPZPL, Endpoint: "http://"}, rendered); err == nil {
		t.Fatalf("expected error for invalid raw tcp endpoint")
	}
}

func TestEncodeZPLZ64RoundTrip(t *testing.T) {
	// Standard CRC-16/XMODEM check vector: "123456789" -> 0x31C3.
	if got := crc16XMODEM([]byte("123456789")); got != 0x31C3 {
		t.Fatalf("crc16XMODEM(\"123456789\") = %04X, want 31C3", got)
	}

	raw := []byte{
		0x00, 0x00, 0x00, 0x00,
		0x00, 0x00, 0x00, 0x00,
		0xFF, 0xA5, 0xFF, 0xFF,
		0x12, 0x34, 0x00, 0x00,
	}
	z64 := encodeZPLZ64(raw)
	if !strings.HasPrefix(z64, ":Z64:") {
		t.Fatalf("expected :Z64: prefix, got %q", z64)
	}
	rest := strings.TrimPrefix(z64, ":Z64:")
	b64, crcHex, ok := strings.Cut(rest, ":")
	if !ok || len(crcHex) != 4 {
		t.Fatalf("malformed :Z64: suffix %q", z64)
	}
	if strings.ContainsAny(b64, "\r\n ") {
		t.Fatalf("base64 payload must not contain whitespace: %q", b64)
	}
	wantCRC := fmt.Sprintf("%04X", crc16XMODEM([]byte(b64)))
	if crcHex != wantCRC {
		t.Fatalf("CRC mismatch: got %s, want %s", crcHex, wantCRC)
	}
	zlibBytes, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		t.Fatalf("base64 decode: %v", err)
	}
	zr, err := zlib.NewReader(bytes.NewReader(zlibBytes))
	if err != nil {
		t.Fatalf("zlib reader: %v", err)
	}
	defer zr.Close()
	decoded, err := io.ReadAll(zr)
	if err != nil {
		t.Fatalf("zlib decompress: %v", err)
	}
	if !bytes.Equal(decoded, raw) {
		t.Fatalf("Z64 round-trip mismatch:\ngot:  %X\nwant: %X", decoded, raw)
	}

	// Verify EncodeZPL embeds :Z64: and omits ^PW/^LL on a real rendered label.
	svc := NewService()
	media := MediaSpec{WidthMM: 57.15, HeightMM: 31.75, DPI: 300, MediaType: MediaTypeDieCut}
	rendered, err := svc.Render(EntityItem, "", LabelPayload{
		EntityType:  EntityItem,
		ProductName: "Candy, Jelly Beans",
		Barcode:     "https://itemized.example/go/i/42",
		DueOnDate:   "2027-10-31",
	}, media)
	if err != nil {
		t.Fatalf("Render failed: %v", err)
	}
	zpl := string(EncodeZPL(rendered))
	if !strings.Contains(zpl, "^GFA,") || !strings.Contains(zpl, ",:Z64:") || !strings.Contains(zpl, "^FS") {
		t.Fatalf("unexpected Z64 ZPL output: %q", zpl[:min(len(zpl), 120)])
	}
	if strings.Contains(zpl, "^PW") || strings.Contains(zpl, "^LL") {
		t.Fatalf("expected ^PW/^LL omitted for ZSB compatibility")
	}
	// 300 DPI 2.25x1.25" label should compress well under 4 KB with Z64.
	if len(zpl) > 4096 {
		t.Fatalf("expected compact Z64 payload (<4096 bytes), got %d bytes", len(zpl))
	}
}

func TestPrintBatchSingleMediaReadyAndPacing(t *testing.T) {
	svc := NewService()
	var getAttrsCount, printJobCount int
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		var reqMsg goipp.Message
		_ = reqMsg.DecodeBytes(body)
		switch goipp.Op(reqMsg.Code) {
		case goipp.OpGetPrinterAttributes:
			getAttrsCount++
			respMsg := goipp.NewResponse(goipp.DefaultVersion, goipp.StatusOk, 1)
			respMsg.Printer.Add(goipp.MakeAttribute("media-ready", goipp.TagKeyword, goipp.String("om_label_50x25mm")))
			enc, _ := respMsg.EncodeBytes()
			w.Header().Set("Content-Type", goipp.ContentType)
			_, _ = w.Write(enc)
		case goipp.OpPrintJob:
			printJobCount++
			if !bytes.Contains(body, []byte("^GFA,21830,21830,74,:Z64:")) {
				t.Errorf("job %d missing auto-detected 50x25mm Z64 payload", printJobCount)
			}
			respMsg := goipp.NewResponse(goipp.DefaultVersion, goipp.StatusOk, 1)
			enc, _ := respMsg.EncodeBytes()
			w.Header().Set("Content-Type", goipp.ContentType)
			_, _ = w.Write(enc)
		default:
			t.Errorf("unexpected IPP op %v", reqMsg.Code)
		}
	}))
	defer srv.Close()

	svc.RegisterDriver(DriverIPPZPL, &IPPDriver{
		Format:        "zpl",
		HTTPClient:    srv.Client(),
		InterJobDelay: time.Millisecond,
		RetryDelays:   []time.Duration{},
	})

	jobs := make([]PrintJob, 5)
	for i := range jobs {
		jobs[i] = PrintJob{
			EntityType: EntityItem,
			Payload: LabelPayload{
				EntityType:  EntityItem,
				ItemID:      int64(i + 1),
				ProductName: "Milk, Whole",
				Barcode:     fmt.Sprintf("https://itemized.example/go/i/%d", i+1),
				DueOnDate:   "2026-12-10",
			},
		}
	}
	errs := svc.PrintBatch(context.Background(), PrinterConfig{
		Driver: DriverIPPZPL, Endpoint: srv.URL, Enabled: true,
		LabelWidthMM: 57.15, LabelHeightMM: 31.75, DPI: 300, MediaType: MediaTypeDieCut, AutoDetectMedia: true,
	}, jobs)
	if len(errs) != 0 {
		t.Fatalf("expected 0 errors, got %v", errs)
	}
	if getAttrsCount != 1 {
		t.Fatalf("expected exactly 1 Get-Printer-Attributes call across 5-label batch, got %d", getAttrsCount)
	}
	if printJobCount != 5 {
		t.Fatalf("expected 5 Print-Job calls, got %d", printJobCount)
	}
}

func TestIPPDriverTransientRetryAndMalformedResponse(t *testing.T) {
	svc := NewService()
	media := MediaSpec{WidthMM: 57.15, HeightMM: 31.75, DPI: 300, MediaType: MediaTypeDieCut}
	rendered, err := svc.Render(EntityItem, "", LabelPayload{
		EntityType:  EntityItem,
		ProductName: "Test",
		Barcode:     "https://itemized.example/go/i/1",
	}, media)
	if err != nil {
		t.Fatalf("render failed: %v", err)
	}
	cfg := PrinterConfig{Driver: DriverIPPZPL, Enabled: true, LabelWidthMM: 57.15, LabelHeightMM: 31.75, DPI: 300}

	// 1. Transient recovery: HTTP 503 -> IPP server-error-busy -> OK.
	attempts := 0
	srv1 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		attempts++
		switch attempts {
		case 1:
			w.WriteHeader(http.StatusServiceUnavailable)
		case 2:
			respMsg := goipp.NewResponse(goipp.DefaultVersion, goipp.StatusErrorBusy, 1)
			respMsg.Operation.Add(goipp.MakeAttribute("status-message", goipp.TagText, goipp.String("printer busy")))
			enc, _ := respMsg.EncodeBytes()
			_, _ = w.Write(enc)
		default:
			respMsg := goipp.NewResponse(goipp.DefaultVersion, goipp.StatusOk, 1)
			enc, _ := respMsg.EncodeBytes()
			_, _ = w.Write(enc)
		}
	}))
	defer srv1.Close()

	drv1 := &IPPDriver{Format: "zpl", HTTPClient: srv1.Client(), RetryDelays: []time.Duration{time.Millisecond, time.Millisecond}}
	cfg.Endpoint = srv1.URL
	if err := drv1.Print(context.Background(), cfg, rendered); err != nil {
		t.Fatalf("expected transient retry to recover, got: %v", err)
	}
	if attempts != 3 {
		t.Fatalf("expected 3 attempts, got %d", attempts)
	}

	// 2. Exhausted retries: always IPP server-error-service-unavailable.
	exhaustedAttempts := 0
	srv2 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		exhaustedAttempts++
		respMsg := goipp.NewResponse(goipp.DefaultVersion, goipp.StatusErrorServiceUnavailable, 1)
		enc, _ := respMsg.EncodeBytes()
		_, _ = w.Write(enc)
	}))
	defer srv2.Close()

	drv2 := &IPPDriver{Format: "zpl", HTTPClient: srv2.Client(), RetryDelays: []time.Duration{time.Millisecond, time.Millisecond}}
	cfg.Endpoint = srv2.URL
	if err := drv2.Print(context.Background(), cfg, rendered); err == nil {
		t.Fatalf("expected error after exhausted retries")
	}
	if exhaustedAttempts != 3 {
		t.Fatalf("expected 3 attempts before failing, got %d", exhaustedAttempts)
	}

	// 3. Non-retryable 4xx fast-fail (HTTP 400).
	fastFailAttempts := 0
	srv3 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		fastFailAttempts++
		w.WriteHeader(http.StatusBadRequest)
	}))
	defer srv3.Close()

	drv3 := &IPPDriver{Format: "zpl", HTTPClient: srv3.Client(), RetryDelays: []time.Duration{time.Millisecond, time.Millisecond}}
	cfg.Endpoint = srv3.URL
	if err := drv3.Print(context.Background(), cfg, rendered); err == nil {
		t.Fatalf("expected error for HTTP 400")
	}
	if fastFailAttempts != 1 {
		t.Fatalf("expected fast-fail on 1st attempt for HTTP 400, got %d", fastFailAttempts)
	}

	// 4. Malformed IPP response body returns decode error instead of nil.
	srv4 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("not-a-valid-ipp-packet"))
	}))
	defer srv4.Close()

	drv4 := &IPPDriver{Format: "zpl", HTTPClient: srv4.Client(), RetryDelays: []time.Duration{time.Millisecond}}
	cfg.Endpoint = srv4.URL
	if err := drv4.Print(context.Background(), cfg, rendered); err == nil || !strings.Contains(err.Error(), "decode ipp response") {
		t.Fatalf("expected decode ipp response error, got: %v", err)
	}
}

func TestValidateMediaSpecRotation(t *testing.T) {
	for _, deg := range []int{0, 90, 180, 270} {
		m := MediaSpec{WidthMM: 62, HeightMM: 100, DPI: 300, MediaType: MediaTypeContinuous, Rotation: deg}
		if err := ValidateMediaSpec(m); err != nil {
			t.Fatalf("expected rotation %d valid, got: %v", deg, err)
		}
	}
	for _, bad := range []int{45, -90, 360, 1} {
		m := MediaSpec{WidthMM: 62, HeightMM: 100, DPI: 300, MediaType: MediaTypeContinuous, Rotation: bad}
		if err := ValidateMediaSpec(m); err == nil {
			t.Fatalf("expected rotation %d to be rejected", bad)
		}
	}
}

func TestRenderLabelRotation(t *testing.T) {
	tmpl, err := DefaultTemplateStruct(EntityItem)
	if err != nil {
		t.Fatalf("DefaultTemplateStruct: %v", err)
	}
	payload := LabelPayload{
		EntityType:  EntityItem,
		ProductName: "Milk, Whole",
		ItemName:    "Organic",
		DueOnDate:   "2026-12-31",
		Barcode:     "https://itemized.example/go/i/42",
	}

	const (
		wMM  = 62.0
		hMM  = 100.0
		dpi  = 300
		wantW = 732  // round(62 * 300 / 25.4)
		wantH = 1181 // round(100 * 300 / 25.4)
	)

	var rot90Label *RenderedLabel
	for _, deg := range []int{0, 90, 180, 270} {
		media := MediaSpec{WidthMM: wMM, HeightMM: hMM, DPI: dpi, MediaType: MediaTypeContinuous, Rotation: deg}
		r, err := RenderLabel(tmpl, payload, media)
		if err != nil {
			t.Fatalf("RenderLabel(rot=%d) failed: %v", deg, err)
		}
		if r.WidthDots != wantW || r.HeightDots != wantH {
			t.Fatalf("rot=%d: got %dx%d, want %dx%d", deg, r.WidthDots, r.HeightDots, wantW, wantH)
		}
		if r.Bitmap.Bounds() != image.Rect(0, 0, wantW, wantH) {
			t.Fatalf("rot=%d: bitmap bounds %v != (0,0)-(%d,%d)", deg, r.Bitmap.Bounds(), wantW, wantH)
		}
		if r.QRRect.Empty() || !r.QRRect.In(r.Bitmap.Bounds()) {
			t.Fatalf("rot=%d: QRRect %v empty or outside %v", deg, r.QRRect, r.Bitmap.Bounds())
		}
		for k, rect := range r.ElementRects {
			if rect.Empty() || !rect.In(r.Bitmap.Bounds()) {
				t.Fatalf("rot=%d: ElementRects[%q]=%v empty or outside %v", deg, k, rect, r.Bitmap.Bounds())
			}
		}
		assertDisjointRects(t, fmt.Sprintf("rot=%d", deg), r.ElementRects)

		// Default item template anchors QR at middle_left on the layout canvas.
		switch deg {
		case 0:
			if r.QRRect.Max.X >= wantW/2 {
				t.Fatalf("rot=0: expected QR on left, got %v", r.QRRect)
			}
		case 90:
			if r.QRRect.Max.Y >= wantH/2 {
				t.Fatalf("rot=90 CW: expected QR on top, got %v", r.QRRect)
			}
			rot90Label = r
		case 180:
			if r.QRRect.Min.X <= wantW/2 {
				t.Fatalf("rot=180: expected QR on right, got %v", r.QRRect)
			}
		case 270:
			if r.QRRect.Min.Y <= wantH/2 {
				t.Fatalf("rot=270 CW: expected QR on bottom, got %v", r.QRRect)
			}
		}
	}

	// Verify asymmetric corner rotation (top_left QR with no text) distinguishes 90 CW / 180 / 270 CW.
	cornerTmpl := Template{
		Version:   1,
		PaddingMM: 2,
		QR:        QRConfig{Enabled: true, Position: PosTopLeft, Size: QRSizeSmall},
		Fields:    []TemplateField{{Field: FieldProductName, Enabled: false, Position: PosBottomRight}},
	}
	countDarkInQuadrant := func(img *image.Gray, qx, qy int) int {
		b := img.Bounds()
		midX, midY := b.Dx()/2, b.Dy()/2
		x0, x1 := 0, midX
		if qx == 1 {
			x0, x1 = midX, b.Dx()
		}
		y0, y1 := 0, midY
		if qy == 1 {
			y0, y1 = midY, b.Dy()
		}
		n := 0
		for y := y0; y < y1; y++ {
			for x := x0; x < x1; x++ {
				if img.GrayAt(x, y).Y < 128 {
					n++
				}
			}
		}
		return n
	}
	wantCorner := map[int][2]int{
		0:   {0, 0}, // top-left
		90:  {1, 0}, // top-right
		180: {1, 1}, // bottom-right
		270: {0, 1}, // bottom-left
	}
	for deg, q := range wantCorner {
		r, err := RenderLabel(cornerTmpl, LabelPayload{Barcode: "https://itemized.example/go/i/1"}, MediaSpec{
			WidthMM: wMM, HeightMM: hMM, DPI: dpi, MediaType: MediaTypeContinuous, Rotation: deg,
		})
		if err != nil {
			t.Fatalf("corner render rot=%d: %v", deg, err)
		}
		for qy := 0; qy <= 1; qy++ {
			for qx := 0; qx <= 1; qx++ {
				dark := countDarkInQuadrant(r.Bitmap, qx, qy)
				if qx == q[0] && qy == q[1] {
					if dark == 0 {
						t.Fatalf("rot=%d: expected dark QR pixels in quadrant (%d,%d)", deg, qx, qy)
					}
				} else if dark != 0 {
					t.Fatalf("rot=%d: expected 0 dark pixels in quadrant (%d,%d), got %d", deg, qx, qy, dark)
				}
			}
		}
	}

	// Verify all encoders succeed on 62 x 100 mm @ 90° and preserve physical dimensions.
	bql, err := EncodeBrotherQL(rot90Label)
	if err != nil || len(bql) == 0 {
		t.Fatalf("EncodeBrotherQL failed on 62x100mm rot=90: err=%v len=%d", err, len(bql))
	}
	pdfBytes, err := rot90Label.PDF()
	if err != nil {
		t.Fatalf("PDF() failed on rot=90: %v", err)
	}
	wantMediaBox := fmt.Sprintf("/MediaBox [0 0 %.4f %.4f]", wMM*72.0/25.4, hMM*72.0/25.4)
	if !strings.Contains(string(pdfBytes), wantMediaBox) {
		t.Fatalf("expected physical MediaBox %q in PDF", wantMediaBox)
	}
	zpl := string(EncodeZPL(rot90Label))
	if !strings.Contains(zpl, "^GFA,") || !strings.Contains(zpl, ":Z64:") {
		t.Fatalf("expected valid ZPL :Z64: ^GFA output")
	}
	tspl := string(EncodeTSPL(rot90Label))
	if !strings.Contains(tspl, fmt.Sprintf("SIZE %.2f mm, %.2f mm", wMM, hMM)) {
		t.Fatalf("expected physical TSPL SIZE in output, got header: %.80s", tspl)
	}
}

type capturePrintDriver struct {
	lastLabel *RenderedLabel
}

func (c *capturePrintDriver) Print(_ context.Context, _ PrinterConfig, label *RenderedLabel) error {
	c.lastLabel = label
	return nil
}

func (c *capturePrintDriver) MediaReady(_ context.Context, _ string) (string, error) {
	return "om_label_62x100mm", nil
}

func TestPrintBatchPreservesRotationWithAutoDetect(t *testing.T) {
	svc := NewService()
	drv := &capturePrintDriver{}
	svc.RegisterDriver(DriverIPPPDF, drv)

	errs := svc.PrintBatch(context.Background(), PrinterConfig{
		Driver: DriverIPPPDF, Endpoint: "http://127.0.0.1:631/ipp/print", Enabled: true,
		LabelWidthMM: 57.15, LabelHeightMM: 31.75, DPI: 300, MediaType: MediaTypeDieCut,
		Rotation: 90, AutoDetectMedia: true,
	}, []PrintJob{{
		EntityType: EntityItem,
		Payload: LabelPayload{
			EntityType:  EntityItem,
			ProductName: "Milk, Whole",
			Barcode:     "https://itemized.example/go/i/1",
		},
	}})
	if len(errs) != 0 {
		t.Fatalf("unexpected PrintBatch errors: %v", errs)
	}
	if drv.lastLabel == nil {
		t.Fatalf("expected captured label")
	}
	if drv.lastLabel.Media.Rotation != 90 {
		t.Fatalf("expected rotation 90 preserved after auto_detect_media, got %d", drv.lastLabel.Media.Rotation)
	}
	if drv.lastLabel.Media.WidthMM != 62 || drv.lastLabel.Media.HeightMM != 100 {
		t.Fatalf("expected auto-detected 62x100mm, got %vx%v", drv.lastLabel.Media.WidthMM, drv.lastLabel.Media.HeightMM)
	}
}
