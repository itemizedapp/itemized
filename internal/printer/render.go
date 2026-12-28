package printer

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"math"
	"strings"
	"time"

	"github.com/skip2/go-qrcode"
	"golang.org/x/image/font"
	"golang.org/x/image/font/opentype"
	"golang.org/x/image/math/fixed"

	"itemized/internal/printer/fonts"
)

// RenderedLabel holds the rendered 1-bit monochrome bitmap and physical metadata.
type RenderedLabel struct {
	Bitmap       *image.Gray
	WidthDots    int
	HeightDots   int
	Media        MediaSpec
	QRRect       image.Rectangle
	ElementRects map[string]image.Rectangle
}

// PNG encodes the rendered monochrome label as a PNG image for live preview.
func (r *RenderedLabel) PNG() ([]byte, error) {
	var buf bytes.Buffer
	if err := png.Encode(&buf, r.Bitmap); err != nil {
		return nil, fmt.Errorf("encode preview png: %w", err)
	}
	return buf.Bytes(), nil
}

// RenderLabel renders a structured 3x3 anchor grid Template and LabelPayload onto a 1-bit
// monochrome bitmap using a strictly non-overlapping row/column layout solver.
func RenderLabel(tmpl Template, payload LabelPayload, media MediaSpec) (*RenderedLabel, error) {
	if err := tmpl.Validate(); err != nil {
		return nil, err
	}
	if err := ValidateMediaSpec(media); err != nil {
		return nil, err
	}

	if payload.PurchasedOnDate != "" && payload.PurchasedDate.IsZero() {
		if t, err := time.Parse("2006-01-02", payload.PurchasedOnDate); err == nil {
			payload.PurchasedDate = t
		}
	}
	if payload.DueOnDate != "" && payload.DueDate.IsZero() {
		if t, err := time.Parse("2006-01-02", payload.DueOnDate); err == nil {
			payload.DueDate = t
		}
	}

	wDots := int(math.Round(media.WidthMM * float64(media.DPI) / 25.4))
	hDots := int(math.Round(media.HeightMM * float64(media.DPI) / 25.4))
	if wDots < 32 {
		wDots = 32
	}
	if hDots < 32 {
		hDots = 32
	}

	canvasW, canvasH := wDots, hDots
	if media.Rotation == 90 || media.Rotation == 270 {
		canvasW, canvasH = hDots, wDots
	}

	img := image.NewGray(image.Rect(0, 0, canvasW, canvasH))
	draw.Draw(img, img.Bounds(), &image.Uniform{C: color.Gray{Y: 255}}, image.Point{}, draw.Src)

	pad := int(math.Round(tmpl.PaddingMM * float64(media.DPI) / 25.4))
	maxPad := min(canvasW, canvasH) / 6
	if pad > maxPad {
		pad = maxPad
	}
	inner := image.Rect(pad, pad, canvasW-pad, canvasH-pad)
	gap := max(6, pad)

	// 1. Collect active fields grouped by 3x3 anchor position.
	groups := map[string][]resolvedField{}
	for _, f := range tmpl.Fields {
		if !f.Enabled {
			continue
		}
		val := resolveFieldValue(f, payload)
		if val == "" {
			continue
		}
		groups[f.Position] = append(groups[f.Position], resolvedField{
			text:     val,
			align:    f.Align,
			size:     f.Size,
			bold:     f.Bold,
			maxLines: f.MaxLines,
			icon:     f.Icon,
		})
	}

	// 2. Partition QR region vs. text region so QR and text never overlap.
	hasQR := tmpl.QR.Enabled && strings.TrimSpace(payload.Barcode) != ""
	var qrRect image.Rectangle
	textRegion := inner
	elementRects := map[string]image.Rectangle{}

	if hasQR {
		qrV, qrH := splitPosition(tmpl.QR.Position)
		qrRect, textRegion = partitionQRAndText(inner, gap, qrV, qrH, tmpl.QR.Size)
		if err := drawQRCode(img, qrRect, payload.Barcode); err != nil {
			return nil, err
		}
		elementRects["qr"] = qrRect
	}

	// 3. Lay out all active fields inside textRegion using a strictly disjoint
	//    row (top / middle / bottom) and column (left / center / right) solver.
	if len(groups) > 0 && textRegion.Dx() >= 16 && textRegion.Dy() >= 12 {
		regFont, err := fonts.Regular()
		if err != nil {
			return nil, fmt.Errorf("load regular font: %w", err)
		}
		boldFont, err := fonts.Bold()
		if err != nil {
			return nil, fmt.Errorf("load bold font: %w", err)
		}
		if err := renderTextGrid(img, textRegion, inner.Dy(), gap, groups, media.DPI, regFont, boldFont, elementRects); err != nil {
			return nil, err
		}
	}

	thresholdMonochrome(img)

	if media.Rotation != 0 {
		img = rotateGray(img, media.Rotation)
		qrRect = rotateRect(qrRect, canvasW, canvasH, media.Rotation)
		for k, rect := range elementRects {
			elementRects[k] = rotateRect(rect, canvasW, canvasH, media.Rotation)
		}
	}

	return &RenderedLabel{
		Bitmap:       img,
		WidthDots:    wDots,
		HeightDots:   hDots,
		Media:        media,
		QRRect:       qrRect,
		ElementRects: elementRects,
	}, nil
}

func qrFraction(qrSize string) float64 {
	switch qrSize {
	case QRSizeSmall:
		return 0.28
	case QRSizeLarge:
		return 0.44
	default:
		return 0.35
	}
}

// partitionQRAndText reserves a disjoint rectangle for the QR code and returns
// the remaining text region (guaranteed !qrRect.Overlaps(textRegion)).
func partitionQRAndText(inner image.Rectangle, gap int, qrV, qrH, qrSize string) (qrRect, textRegion image.Rectangle) {
	frac := qrFraction(qrSize)
	if qrH == AlignLeft || qrH == AlignRight {
		side := min(inner.Dy(), int(math.Round(float64(inner.Dx())*frac)))
		if side < 24 {
			side = min(inner.Dx()/2, inner.Dy())
		}
		var y0 int
		switch qrV {
		case "top":
			y0 = inner.Min.Y
		case "bottom":
			y0 = inner.Max.Y - side
		default:
			y0 = inner.Min.Y + (inner.Dy()-side)/2
		}
		if qrH == AlignLeft {
			qrRect = image.Rect(inner.Min.X, y0, inner.Min.X+side, y0+side)
			textRegion = image.Rect(qrRect.Max.X+gap, inner.Min.Y, inner.Max.X, inner.Max.Y)
		} else {
			qrRect = image.Rect(inner.Max.X-side, y0, inner.Max.X, y0+side)
			textRegion = image.Rect(inner.Min.X, inner.Min.Y, qrRect.Min.X-gap, inner.Max.Y)
		}
		return qrRect, textRegion
	}

	// Center column QR (top_center, middle_center, bottom_center): split vertically.
	side := min(inner.Dx(), int(math.Round(float64(inner.Dy())*frac)))
	if side < 24 {
		side = min(inner.Dx(), inner.Dy()/2)
	}
	x0 := inner.Min.X + (inner.Dx()-side)/2
	switch qrV {
	case "top":
		qrRect = image.Rect(x0, inner.Min.Y, x0+side, inner.Min.Y+side)
		textRegion = image.Rect(inner.Min.X, qrRect.Max.Y+gap, inner.Max.X, inner.Max.Y)
	case "bottom":
		qrRect = image.Rect(x0, inner.Max.Y-side, x0+side, inner.Max.Y)
		textRegion = image.Rect(inner.Min.X, inner.Min.Y, inner.Max.X, qrRect.Min.Y-gap)
	default: // middle_center: place QR centered, reserve space below for text if any.
		qrRect = image.Rect(x0, inner.Min.Y+(inner.Dy()-side)/2, x0+side, inner.Min.Y+(inner.Dy()-side)/2+side)
		textRegion = image.Rect(inner.Min.X, qrRect.Max.Y+gap, inner.Max.X, inner.Max.Y)
	}
	return qrRect, textRegion
}

type cellLayout struct {
	pos      string
	col      string
	blocks   []laidOutBlock
	height   int
	blockGap int
	xMin     int
	xMax     int
}

type rowLayout struct {
	row    string
	cells  []cellLayout
	height int
}

// renderTextGrid partitions textRegion across occupied vertical rows (top, middle, bottom)
// and occupied horizontal columns (left, center, right) with strict non-overlapping bounds.
func renderTextGrid(
	dst *image.Gray,
	region image.Rectangle,
	refHeightPx int,
	gap int,
	groups map[string][]resolvedField,
	dpi int,
	regFont, boldFont *opentype.Font,
	elementRects map[string]image.Rectangle,
) error {
	rowNames := []string{"top", "middle", "bottom"}
	colNames := []string{AlignLeft, AlignCenter, AlignRight}

	// Identify occupied rows and their occupied columns.
	type occupiedRow struct {
		row  string
		cols []string
	}
	var occRows []occupiedRow
	for _, r := range rowNames {
		var cols []string
		for _, c := range colNames {
			if len(groups[r+"_"+c]) > 0 {
				cols = append(cols, c)
			}
		}
		if len(cols) > 0 {
			occRows = append(occRows, occupiedRow{row: r, cols: cols})
		}
	}
	if len(occRows) == 0 {
		return nil
	}

	buildAtScale := func(scale float64) ([]rowLayout, int, error) {
		var rows []rowLayout
		totalH := 0
		for ri, or := range occRows {
			rl := rowLayout{row: or.row}
			nCols := len(or.cols)
			colW := (region.Dx() - gap*(nCols-1)) / nCols
			if colW < 16 {
				colW = 16
			}
			for ci, c := range or.cols {
				pos := or.row + "_" + c
				x0 := region.Min.X + ci*(colW+gap)
				x1 := x0 + colW
				if ci == nCols-1 {
					x1 = region.Max.X
				}
				blocks, h, bg, err := layoutBlocks(groups[pos], x1-x0, refHeightPx, dpi, scale, regFont, boldFont)
				if err != nil {
					closeRowLayouts(rows)
					return nil, 0, err
				}
				rl.cells = append(rl.cells, cellLayout{
					pos:      pos,
					col:      c,
					blocks:   blocks,
					height:   h,
					blockGap: bg,
					xMin:     x0,
					xMax:     x1,
				})
				if h > rl.height {
					rl.height = h
				}
			}
			rows = append(rows, rl)
			totalH += rl.height
			if ri < len(occRows)-1 {
				totalH += gap
			}
		}
		return rows, totalH, nil
	}

	// Uniformly downscale fonts until all occupied rows + gaps fit inside region.Dy().
	var chosen []rowLayout
	for scale := 1.0; scale >= 0.40; scale -= 0.05 {
		rows, totalH, err := buildAtScale(scale)
		if err != nil {
			return err
		}
		chosen = rows
		if totalH <= region.Dy() {
			break
		}
		closeRowLayouts(rows)
		chosen = nil
	}
	if chosen == nil {
		var err error
		chosen, _, err = buildAtScale(0.35)
		if err != nil {
			return err
		}
	}
	defer closeRowLayouts(chosen)

	// Assign strictly disjoint vertical [y0, y1] bands to each occupied row.
	rowY := computeRowBands(chosen, region.Min.Y, region.Max.Y, gap)

	// Draw each cell strictly inside its own disjoint rectangle.
	for i, rl := range chosen {
		y0, y1 := rowY[i][0], rowY[i][1]
		for _, cell := range rl.cells {
			cellRect := image.Rect(cell.xMin, y0, cell.xMax, y1)
			elementRects[cell.pos] = cellRect
			drawCellBlocks(dst, cellRect, rl.row, cell.blocks, cell.height, cell.blockGap)
		}
	}
	return nil
}

func closeRowLayouts(rows []rowLayout) {
	for _, rl := range rows {
		for _, c := range rl.cells {
			closeBlockFaces(c.blocks)
		}
	}
}

// computeRowBands returns disjoint [y0, y1] intervals for each occupied row in order.
func computeRowBands(rows []rowLayout, yMin, yMax, gap int) [][2]int {
	n := len(rows)
	bands := make([][2]int, n)
	if n == 0 {
		return bands
	}
	avail := yMax - yMin

	switch n {
	case 1:
		h := min(rows[0].height, avail)
		switch rows[0].row {
		case "top":
			bands[0] = [2]int{yMin, yMin + h}
		case "bottom":
			bands[0] = [2]int{yMax - h, yMax}
		default: // middle
			start := yMin + (avail-h)/2
			bands[0] = [2]int{start, start + h}
		}
	case 2:
		h0, h1 := rows[0].height, rows[1].height
		if h0+gap+h1 > avail {
			// Proportional shrink of band budgets to guarantee zero overlap.
			budget := max(2, avail-gap)
			h0 = max(1, (budget*h0)/(h0+h1))
			h1 = max(1, budget-h0)
		}
		r0, r1 := rows[0].row, rows[1].row
		if r0 == "top" && r1 == "bottom" {
			bands[0] = [2]int{yMin, yMin + h0}
			bands[1] = [2]int{yMax - h1, yMax}
		} else if r0 == "top" && r1 == "middle" {
			bands[0] = [2]int{yMin, yMin + h0}
			minStart := bands[0][1] + gap
			ideal := yMin + (avail-h1)/2
			start := max(minStart, min(ideal, yMax-h1))
			bands[1] = [2]int{start, start + h1}
		} else { // middle + bottom
			bands[1] = [2]int{yMax - h1, yMax}
			maxEnd := bands[1][0] - gap
			ideal := yMin + (avail-h0)/2
			start := min(ideal, maxEnd-h0)
			if start < yMin {
				start = yMin
			}
			bands[0] = [2]int{start, min(start+h0, maxEnd)}
		}
	default: // all 3 rows: top, middle, bottom
		h0, h1, h2 := rows[0].height, rows[1].height, rows[2].height
		total := h0 + h1 + h2
		if total+2*gap > avail {
			budget := max(3, avail-2*gap)
			h0 = max(1, (budget*h0)/total)
			h2 = max(1, (budget*h2)/total)
			h1 = max(1, budget-h0-h2)
		}
		bands[0] = [2]int{yMin, yMin + h0}
		bands[2] = [2]int{yMax - h2, yMax}
		midMin := bands[0][1] + gap
		midMax := bands[2][0] - gap
		start := midMin + max(0, (midMax-midMin-h1)/2)
		bands[1] = [2]int{start, min(start+h1, midMax)}
	}
	return bands
}

func drawCellBlocks(dst *image.Gray, box image.Rectangle, vAnchor string, blocks []laidOutBlock, totalH, blockGap int) {
	var y int
	switch vAnchor {
	case "bottom":
		y = box.Max.Y - totalH
		if y < box.Min.Y {
			y = box.Min.Y
		}
	case "middle":
		y = box.Min.Y + (box.Dy()-totalH)/2
		if y < box.Min.Y {
			y = box.Min.Y
		}
	default:
		y = box.Min.Y
	}

	for _, blk := range blocks {
		iconPad := 0
		if blk.icon != "" && blk.icon != IconNone {
			iconPad = blk.iconSize + max(4, blk.iconSize/4)
		}
		d := &font.Drawer{
			Dst:  dst,
			Src:  &image.Uniform{C: color.Gray{Y: 0}},
			Face: blk.face,
		}
		for li, line := range blk.lines {
			if y+blk.ascent > box.Max.Y+2 {
				break
			}
			lineW := measureString(blk.face, line)
			contentW := lineW
			if li == 0 && iconPad > 0 {
				contentW += iconPad
			}
			var startX int
			switch blk.align {
			case AlignRight:
				startX = box.Max.X - contentW
			case AlignCenter:
				startX = box.Min.X + (box.Dx()-contentW)/2
			default:
				startX = box.Min.X
			}
			if startX < box.Min.X {
				startX = box.Min.X
			}

			textX := startX
			if li == 0 && iconPad > 0 {
				iconY := y + max(0, (blk.lineHeight-blk.iconSize)/2)
				drawIcon(dst, blk.icon, startX, iconY, blk.iconSize)
				textX += iconPad
			} else if li > 0 && iconPad > 0 && blk.align == AlignLeft {
				textX += iconPad
			}

			d.Dot = fixed.P(textX, y+blk.ascent)
			d.DrawString(line)
			y += blk.lineHeight
		}
		y += blockGap
	}
}

func drawQRCode(dst *image.Gray, box image.Rectangle, content string) error {
	if box.Dx() <= 0 || box.Dy() <= 0 {
		return nil
	}
	qr, err := qrcode.New(content, qrcode.Medium)
	if err != nil {
		return fmt.Errorf("generate qr code: %w", err)
	}
	qr.DisableBorder = true
	matrix := qr.Bitmap()
	n := len(matrix)
	if n == 0 {
		return nil
	}
	side := min(box.Dx(), box.Dy())
	scale := side / n
	if scale < 1 {
		scale = 1
	}
	actual := scale * n
	ox := box.Min.X + (box.Dx()-actual)/2
	oy := box.Min.Y + (box.Dy()-actual)/2

	black := color.Gray{Y: 0}
	for row := 0; row < n; row++ {
		for col := 0; col < n; col++ {
			if !matrix[row][col] {
				continue
			}
			for dy := 0; dy < scale; dy++ {
				py := oy + row*scale + dy
				if py < dst.Bounds().Min.Y || py >= dst.Bounds().Max.Y {
					continue
				}
				for dx := 0; dx < scale; dx++ {
					px := ox + col*scale + dx
					if px < dst.Bounds().Min.X || px >= dst.Bounds().Max.X {
						continue
					}
					dst.SetGray(px, py, black)
				}
			}
		}
	}
	return nil
}

type resolvedField struct {
	text     string
	align    string
	size     string
	bold     bool
	maxLines int
	icon     string
}

func resolveFieldValue(f TemplateField, p LabelPayload) string {
	dateFmt := f.DateFormat
	if strings.TrimSpace(dateFmt) == "" {
		dateFmt = "2006-01-02"
	}
	var val string
	switch f.Field {
	case FieldProductName:
		val = strings.TrimSpace(p.ProductName)
	case FieldItemName:
		val = strings.TrimSpace(p.ItemName)
	case FieldDueDate:
		if !p.DueDate.IsZero() {
			val = p.DueDate.Format(dateFmt)
		} else if p.DueOnDate != "" {
			val = p.DueOnDate
		}
	case FieldPurchasedDate:
		if !p.PurchasedDate.IsZero() {
			val = p.PurchasedDate.Format(dateFmt)
		} else if p.PurchasedOnDate != "" {
			val = p.PurchasedOnDate
		}
	case FieldLocationName:
		val = strings.TrimSpace(p.LocationName)
	case FieldParentLocationName:
		val = strings.TrimSpace(p.ParentLocationName)
	case FieldCategoryName:
		val = strings.TrimSpace(p.CategoryName)
	case FieldFreezerBadge:
		if p.IsFreezer {
			if strings.TrimSpace(f.Prefix) != "" {
				return strings.TrimSpace(f.Prefix)
			}
			return "Freezer"
		}
		return ""
	case FieldBarcodeText:
		val = strings.TrimSpace(p.Barcode)
	case FieldCustomText:
		return strings.TrimSpace(f.Prefix)
	}
	if val == "" {
		return ""
	}
	if strings.TrimSpace(f.Prefix) != "" {
		return strings.TrimSpace(f.Prefix) + " " + val
	}
	return val
}

type laidOutBlock struct {
	lines      []string
	align      string
	face       font.Face
	lineHeight int
	ascent     int
	icon       string
	iconSize   int
}

func closeBlockFaces(blocks []laidOutBlock) {
	for _, b := range blocks {
		if b.face != nil {
			_ = b.face.Close()
		}
	}
}

func fontPoints(size string, refHeightPx, dpi int, scale float64) float64 {
	boxPt := float64(refHeightPx) * 72.0 / float64(dpi)
	var mult float64
	switch size {
	case FontSizeXS:
		mult = 0.11
	case FontSizeSM:
		mult = 0.14
	case FontSizeMD:
		mult = 0.18
	case FontSizeLG:
		mult = 0.23
	case FontSizeXL:
		mult = 0.29
	default: // auto
		mult = 0.20
	}
	pt := boxPt * mult * scale
	if pt < 6 {
		pt = 6
	}
	if pt > 36 {
		pt = 36
	}
	return pt
}

func layoutBlocks(active []resolvedField, maxWidthPx, refHeightPx, dpi int, scale float64, regFont, boldFont *opentype.Font) ([]laidOutBlock, int, int, error) {
	blockGap := max(4, int(math.Round(float64(dpi)*0.02)))
	blocks := make([]laidOutBlock, 0, len(active))
	totalH := 0

	for idx, f := range active {
		pt := fontPoints(f.size, refHeightPx, dpi, scale)
		otf := regFont
		if f.bold {
			otf = boldFont
		}
		face, err := opentype.NewFace(otf, &opentype.FaceOptions{
			Size:    pt,
			DPI:     float64(dpi),
			Hinting: font.HintingFull,
		})
		if err != nil {
			closeBlockFaces(blocks)
			return nil, 0, 0, fmt.Errorf("create font face: %w", err)
		}
		metrics := face.Metrics()
		lineH := metrics.Height.Ceil()
		ascent := metrics.Ascent.Ceil()
		if lineH < 8 {
			lineH = 8
		}
		iconSize := 0
		availW := maxWidthPx
		if f.icon != "" && f.icon != IconNone {
			iconSize = max(10, int(math.Round(float64(lineH)*0.82)))
			availW -= iconSize + max(4, iconSize/4)
		}
		if availW < 16 {
			availW = 16
		}
		lines := wrapText(f.text, face, availW, f.maxLines)
		blocks = append(blocks, laidOutBlock{
			lines:      lines,
			align:      f.align,
			face:       face,
			lineHeight: lineH,
			ascent:     ascent,
			icon:       f.icon,
			iconSize:   iconSize,
		})
		totalH += len(lines) * lineH
		if idx < len(active)-1 {
			totalH += blockGap
		}
	}
	return blocks, totalH, blockGap, nil
}

func wrapText(text string, face font.Face, maxWidthPx, maxLines int) []string {
	if maxLines <= 0 {
		maxLines = 1
	}
	words := strings.Fields(text)
	if len(words) == 0 {
		return nil
	}
	var lines []string
	cur := ""
	for i, w := range words {
		candidate := w
		if cur != "" {
			candidate = cur + " " + w
		}
		if measureString(face, candidate) <= maxWidthPx {
			cur = candidate
			continue
		}
		if cur == "" {
			lines = append(lines, truncateToWidth(w, face, maxWidthPx))
		} else {
			lines = append(lines, cur)
			cur = w
		}
		if len(lines) == maxLines {
			if i < len(words)-1 || cur != "" {
				lines[maxLines-1] = truncateToWidth(lines[maxLines-1]+"...", face, maxWidthPx)
			}
			return lines
		}
	}
	if cur != "" {
		if len(lines) == maxLines-1 {
			lines = append(lines, truncateToWidth(cur, face, maxWidthPx))
		} else if len(lines) < maxLines {
			lines = append(lines, cur)
		}
	}
	return lines
}

func measureString(face font.Face, s string) int {
	return font.MeasureString(face, s).Ceil()
}

func truncateToWidth(s string, face font.Face, maxWidthPx int) string {
	if measureString(face, s) <= maxWidthPx {
		return s
	}
	runes := []rune(strings.TrimSuffix(s, "..."))
	for len(runes) > 1 {
		runes = runes[:len(runes)-1]
		cand := string(runes) + "..."
		if measureString(face, cand) <= maxWidthPx {
			return cand
		}
	}
	return string(runes)
}

func thresholdMonochrome(img *image.Gray) {
	pix := img.Pix
	for i := range pix {
		if pix[i] < 160 {
			pix[i] = 0
		} else {
			pix[i] = 255
		}
	}
}

func rotateGray(src *image.Gray, deg int) *image.Gray {
	if deg == 0 {
		return src
	}
	sw, sh := src.Bounds().Dx(), src.Bounds().Dy()
	switch deg {
	case 90:
		dst := image.NewGray(image.Rect(0, 0, sh, sw))
		for y := 0; y < sh; y++ {
			for x := 0; x < sw; x++ {
				dst.SetGray(sh-1-y, x, src.GrayAt(x, y))
			}
		}
		return dst
	case 180:
		dst := image.NewGray(image.Rect(0, 0, sw, sh))
		for y := 0; y < sh; y++ {
			for x := 0; x < sw; x++ {
				dst.SetGray(sw-1-x, sh-1-y, src.GrayAt(x, y))
			}
		}
		return dst
	case 270:
		dst := image.NewGray(image.Rect(0, 0, sh, sw))
		for y := 0; y < sh; y++ {
			for x := 0; x < sw; x++ {
				dst.SetGray(y, sw-1-x, src.GrayAt(x, y))
			}
		}
		return dst
	default:
		return src
	}
}

func rotateRect(r image.Rectangle, sw, sh, deg int) image.Rectangle {
	if r.Empty() || deg == 0 {
		return r
	}
	switch deg {
	case 90:
		return image.Rect(sh-r.Max.Y, r.Min.X, sh-r.Min.Y, r.Max.X)
	case 180:
		return image.Rect(sw-r.Max.X, sh-r.Max.Y, sw-r.Min.X, sh-r.Min.Y)
	case 270:
		return image.Rect(r.Min.Y, sw-r.Max.X, r.Max.Y, sw-r.Min.X)
	default:
		return r
	}
}

// 12x12 monochrome icon templates ('#' = black, '.' = white).
var iconBitmaps = map[string][]string{
	IconHourglass: {
		"############",
		"############",
		".#........#.",
		".#........#.",
		"..#..##..#..",
		"...##..##...",
		"....####....",
		"...#.##.#...",
		"..#..##..#..",
		".#..####..#.",
		"############",
		"############",
	},
	IconSnowflake: {
		".....##.....",
		"..#..##..#..",
		"...#.##.#...",
		".#..####..#.",
		"..########..",
		"############",
		"############",
		"..########..",
		".#..####..#.",
		"...#.##.#...",
		"..#..##..#..",
		".....##.....",
	},
	IconCalendar: {
		"..##....##..",
		"############",
		"############",
		"#..........#",
		"#.##.##.##.#",
		"#.##.##.##.#",
		"#..........#",
		"#.##.##.##.#",
		"#.##.##.##.#",
		"#..........#",
		"############",
		"............",
	},
	IconBox: {
		"....####....",
		"..########..",
		".##..##..##.",
		"############",
		"#....##....#",
		"#....##....#",
		"#....##....#",
		"#....##....#",
		".##..##..##.",
		"..########..",
		"....####....",
		"............",
	},
	IconPin: {
		"....####....",
		"..########..",
		".###....###.",
		".##..##..##.",
		".##..##..##.",
		".###....###.",
		"..########..",
		"...######...",
		"....####....",
		".....##.....",
		".....##.....",
		"............",
	},
}

func drawIcon(dst *image.Gray, name string, ox, oy, size int) {
	grid, ok := iconBitmaps[name]
	if !ok || len(grid) == 0 || size <= 0 {
		return
	}
	n := len(grid)
	black := color.Gray{Y: 0}
	for py := 0; py < size; py++ {
		sy := (py * n) / size
		row := grid[sy]
		for px := 0; px < size; px++ {
			sx := (px * len(row)) / size
			if row[sx] == '#' {
				x, y := ox+px, oy+py
				if x >= dst.Bounds().Min.X && x < dst.Bounds().Max.X && y >= dst.Bounds().Min.Y && y < dst.Bounds().Max.Y {
					dst.SetGray(x, y, black)
				}
			}
		}
	}
}
