package printer

import (
	"bytes"
	"compress/zlib"
	"fmt"
	"strings"
)

// PDF encodes a single rendered 1-bit monochrome label into a single-page PDF 1.4
// document whose MediaBox matches the exact physical label dimensions in points.
func (r *RenderedLabel) PDF() ([]byte, error) {
	return EncodeMultiPagePDF([]*RenderedLabel{r})
}

// EncodeMultiPagePDF encodes one or more rendered 1-bit monochrome labels into a
// single PDF 1.4 document with one exact-size label per page.
func EncodeMultiPagePDF(labels []*RenderedLabel) ([]byte, error) {
	if len(labels) == 0 {
		return nil, fmt.Errorf("at least one label is required to encode PDF")
	}

	numPages := len(labels)
	totalObjs := 2 + 3*numPages
	offsets := make([]int, totalObjs+1) // 1-indexed

	var pdf bytes.Buffer
	pdf.WriteString("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n")

	writeObj := func(num int, body string) {
		offsets[num] = pdf.Len()
		fmt.Fprintf(&pdf, "%d 0 obj\n%s\nendobj\n", num, body)
	}

	var kids []string
	for i := 0; i < numPages; i++ {
		kids = append(kids, fmt.Sprintf("%d 0 R", 3+3*i))
	}

	writeObj(1, "<< /Type /Catalog /Pages 2 0 R >>")
	writeObj(2, fmt.Sprintf("<< /Type /Pages /Kids [%s] /Count %d >>", strings.Join(kids, " "), numPages))

	for i, r := range labels {
		if r == nil || r.Bitmap == nil {
			return nil, fmt.Errorf("label at index %d is nil", i)
		}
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

		pageObj := 3 + 3*i
		contentObj := 4 + 3*i
		imgObj := 5 + 3*i

		wPt := r.Media.WidthMM * 72.0 / 25.4
		hPt := r.Media.HeightMM * 72.0 / 25.4
		contentStream := fmt.Sprintf("q %.4f 0 0 %.4f 0 0 cm /Im0 Do Q\n", wPt, hPt)

		writeObj(pageObj, fmt.Sprintf(
			"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.4f %.4f] /Resources << /XObject << /Im0 %d 0 R >> >> /Contents %d 0 R >>",
			wPt, hPt, imgObj, contentObj,
		))
		writeObj(contentObj, fmt.Sprintf(
			"<< /Length %d >>\nstream\n%sendstream",
			len(contentStream), contentStream,
		))

		offsets[imgObj] = pdf.Len()
		fmt.Fprintf(&pdf,
			"%d 0 obj\n<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode /Length %d >>\nstream\n",
			imgObj, w, h, imgStream.Len(),
		)
		pdf.Write(imgStream.Bytes())
		pdf.WriteString("\nendstream\nendobj\n")
	}

	xrefOffset := pdf.Len()
	fmt.Fprintf(&pdf, "xref\n0 %d\n0000000000 65535 f \n", totalObjs+1)
	for i := 1; i <= totalObjs; i++ {
		fmt.Fprintf(&pdf, "%010d 00000 n \n", offsets[i])
	}
	fmt.Fprintf(&pdf, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", totalObjs+1, xrefOffset)

	return pdf.Bytes(), nil
}
