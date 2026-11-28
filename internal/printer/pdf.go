package printer

import (
	"bytes"
	"compress/zlib"
	"fmt"
)

// PDF encodes the rendered 1-bit monochrome label into a single-page PDF 1.4
// document whose MediaBox matches the exact physical label dimensions in points.
func (r *RenderedLabel) PDF() ([]byte, error) {
	w := r.WidthDots
	h := r.HeightDots
	rowBytes := (w + 7) / 8

	// Pack 1-bit monochrome rows (PDF DeviceGray BitsPerComponent=1: 1 = white, 0 = black).
	raw := make([]byte, rowBytes*h)
	for y := 0; y < h; y++ {
		rowOff := y * rowBytes
		for x := 0; x < w; x++ {
			if r.Bitmap.GrayAt(x, y).Y >= 128 {
				raw[rowOff+(x/8)] |= 1 << (7 - uint(x%8))
			}
		}
		// Pad unused trailing bits on the row with white (1).
		if rem := w % 8; rem != 0 {
			mask := byte((1 << uint(8-rem)) - 1)
			raw[rowOff+rowBytes-1] |= mask
		}
	}

	var imgStream bytes.Buffer
	zw := zlib.NewWriter(&imgStream)
	if _, err := zw.Write(raw); err != nil {
		return nil, fmt.Errorf("compress pdf image stream: %w", err)
	}
	if err := zw.Close(); err != nil {
		return nil, fmt.Errorf("close pdf zlib writer: %w", err)
	}

	wPt := r.Media.WidthMM * 72.0 / 25.4
	hPt := r.Media.HeightMM * 72.0 / 25.4
	contentStream := fmt.Sprintf("q %.4f 0 0 %.4f 0 0 cm /Im0 Do Q\n", wPt, hPt)

	var pdf bytes.Buffer
	pdf.WriteString("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n")

	offsets := make([]int, 6) // 1-indexed objects 1..5
	writeObj := func(num int, body string) {
		offsets[num] = pdf.Len()
		fmt.Fprintf(&pdf, "%d 0 obj\n%s\nendobj\n", num, body)
	}

	writeObj(1, "<< /Type /Catalog /Pages 2 0 R >>")
	writeObj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>")
	writeObj(3, fmt.Sprintf(
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.4f %.4f] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>",
		wPt, hPt,
	))
	writeObj(4, fmt.Sprintf(
		"<< /Length %d >>\nstream\n%sendstream",
		len(contentStream), contentStream,
	))

	// Object 5: 1-bit FlateDecode image XObject.
	offsets[5] = pdf.Len()
	fmt.Fprintf(&pdf,
		"5 0 obj\n<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode /Length %d >>\nstream\n",
		w, h, imgStream.Len(),
	)
	pdf.Write(imgStream.Bytes())
	pdf.WriteString("\nendstream\nendobj\n")

	xrefOffset := pdf.Len()
	pdf.WriteString("xref\n0 6\n0000000000 65535 f \n")
	for i := 1; i <= 5; i++ {
		fmt.Fprintf(&pdf, "%010d 00000 n \n", offsets[i])
	}
	fmt.Fprintf(&pdf, "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", xrefOffset)

	return pdf.Bytes(), nil
}
