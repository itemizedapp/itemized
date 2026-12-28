package printer

import (
	"embed"
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

//go:embed templates/*.json
var defaultTemplatesFS embed.FS

const (
	PosTopLeft      = "top_left"
	PosTopCenter    = "top_center"
	PosTopRight     = "top_right"
	PosMiddleLeft   = "middle_left"
	PosMiddleCenter = "middle_center"
	PosMiddleRight  = "middle_right"
	PosBottomLeft   = "bottom_left"
	PosBottomCenter = "bottom_center"
	PosBottomRight  = "bottom_right"

	AlignLeft   = "left"
	AlignCenter = "center"
	AlignRight  = "right"

	QRSizeSmall  = "sm"
	QRSizeMedium = "md"
	QRSizeLarge  = "lg"

	FontSizeXS   = "xs"
	FontSizeSM   = "sm"
	FontSizeMD   = "md"
	FontSizeLG   = "lg"
	FontSizeXL   = "xl"
	FontSizeAuto = "auto"

	IconNone      = "none"
	IconHourglass = "hourglass"
	IconSnowflake = "snowflake"
	IconCalendar  = "calendar"
	IconBox       = "box"
	IconPin       = "pin"

	FieldProductName        = "product_name"
	FieldItemName           = "item_name"
	FieldDueDate            = "due_date"
	FieldPurchasedDate      = "purchased_date"
	FieldLocationName       = "location_name"
	FieldParentLocationName = "parent_location_name"
	FieldCategoryName       = "category_name"
	FieldFreezerBadge       = "freezer_badge"
	FieldBarcodeText        = "barcode_text"
	FieldCustomText         = "custom_text"

	MediaTypeDieCut     = "die_cut"
	MediaTypeContinuous = "continuous"

	DefaultLabelWidthMM  = 57.15 // 2.25 inches
	DefaultLabelHeightMM = 31.75 // 1.25 inches
)

// MediaSpec defines physical label dimensions, print resolution, and rotation.
type MediaSpec struct {
	WidthMM   float64 `json:"width_mm"`
	HeightMM  float64 `json:"height_mm"`
	DPI       int     `json:"dpi"`
	MediaType string  `json:"media_type"`
	Rotation  int     `json:"rotation"`
}

// Normalize fills zero defaults and validates MediaSpec values.
func (m MediaSpec) Normalize(driver string) (MediaSpec, error) {
	if m.WidthMM == 0 {
		m.WidthMM = DefaultLabelWidthMM
	}
	if m.HeightMM == 0 {
		m.HeightMM = DefaultLabelHeightMM
	}
	if m.DPI == 0 {
		m.DPI = DefaultDPI(driver)
	}
	if m.MediaType == "" {
		m.MediaType = MediaTypeDieCut
	}
	if err := ValidateMediaSpec(m); err != nil {
		return MediaSpec{}, err
	}
	return m, nil
}

// ValidateMediaSpec verifies physical dimensions, DPI, and media type.
func ValidateMediaSpec(m MediaSpec) error {
	if m.WidthMM <= 0 || m.WidthMM > 300 {
		return fmt.Errorf("label_width_mm must be between 0 and 300")
	}
	if m.HeightMM <= 0 || m.HeightMM > 300 {
		return fmt.Errorf("label_height_mm must be between 0 and 300")
	}
	if m.DPI != 203 && m.DPI != 300 && m.DPI != 600 {
		return fmt.Errorf("dpi must be 203, 300, or 600")
	}
	if m.MediaType != MediaTypeDieCut && m.MediaType != MediaTypeContinuous {
		return fmt.Errorf("media_type must be die_cut or continuous")
	}
	if m.Rotation != 0 && m.Rotation != 90 && m.Rotation != 180 && m.Rotation != 270 {
		return fmt.Errorf("rotation must be 0, 90, 180, or 270")
	}
	return nil
}

// QRConfig configures the optional QR code element on the 3x3 anchor grid.
type QRConfig struct {
	Enabled  bool   `json:"enabled"`
	Position string `json:"position"`
	Size     string `json:"size"`
}

// Template defines a printer-agnostic structured label layout using a 3x3 anchor grid.
type Template struct {
	Version   int             `json:"version"`
	PaddingMM float64         `json:"padding_mm"`
	QR        QRConfig        `json:"qr"`
	Fields    []TemplateField `json:"fields"`
}

// TemplateField configures one text/icon element placed at a 3x3 anchor position.
type TemplateField struct {
	Field      string `json:"field"`
	Enabled    bool   `json:"enabled"`
	Position   string `json:"position"`
	Align      string `json:"align"`
	Size       string `json:"size"`
	Bold       bool   `json:"bold"`
	MaxLines   int    `json:"max_lines"`
	Icon       string `json:"icon,omitempty"`
	Prefix     string `json:"prefix,omitempty"`
	DateFormat string `json:"date_format,omitempty"`
}

var validPositions = map[string]bool{
	PosTopLeft:      true,
	PosTopCenter:    true,
	PosTopRight:     true,
	PosMiddleLeft:   true,
	PosMiddleCenter: true,
	PosMiddleRight:  true,
	PosBottomLeft:   true,
	PosBottomCenter: true,
	PosBottomRight:  true,
}

var validAligns = map[string]bool{
	AlignLeft:   true,
	AlignCenter: true,
	AlignRight:  true,
}

var validQRSizes = map[string]bool{
	QRSizeSmall:  true,
	QRSizeMedium: true,
	QRSizeLarge:  true,
}

var validFontSizes = map[string]bool{
	FontSizeXS:   true,
	FontSizeSM:   true,
	FontSizeMD:   true,
	FontSizeLG:   true,
	FontSizeXL:   true,
	FontSizeAuto: true,
}

var validIcons = map[string]bool{
	"":            true,
	IconNone:      true,
	IconHourglass: true,
	IconSnowflake: true,
	IconCalendar:  true,
	IconBox:       true,
	IconPin:       true,
}

var validFields = map[string]bool{
	FieldProductName:        true,
	FieldItemName:           true,
	FieldDueDate:            true,
	FieldPurchasedDate:      true,
	FieldLocationName:       true,
	FieldParentLocationName: true,
	FieldCategoryName:       true,
	FieldFreezerBadge:       true,
	FieldBarcodeText:        true,
	FieldCustomText:         true,
}

// ParseAndValidateTemplate decodes and validates a structured JSON template.
func ParseAndValidateTemplate(raw string) (Template, error) {
	var t Template
	dec := json.NewDecoder(strings.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&t); err != nil {
		return Template{}, fmt.Errorf("invalid template JSON: %w", err)
	}
	if err := t.Validate(); err != nil {
		return Template{}, err
	}
	return t, nil
}

// Validate normalizes optional defaults and checks all template fields.
func (t *Template) Validate() error {
	if t.Version == 0 {
		t.Version = 1
	}
	if t.Version != 1 {
		return fmt.Errorf("unsupported template version %d", t.Version)
	}
	if t.PaddingMM < 0 || t.PaddingMM > 20 {
		return fmt.Errorf("padding_mm must be between 0 and 20")
	}
	if t.QR.Position == "" {
		t.QR.Position = PosMiddleLeft
	}
	if !validPositions[t.QR.Position] {
		return fmt.Errorf("unsupported qr.position %q", t.QR.Position)
	}
	if t.QR.Size == "" {
		t.QR.Size = QRSizeMedium
	}
	if !validQRSizes[t.QR.Size] {
		return fmt.Errorf("unsupported qr.size %q", t.QR.Size)
	}
	if len(t.Fields) == 0 {
		return fmt.Errorf("template must define at least one field")
	}
	for i := range t.Fields {
		f := &t.Fields[i]
		if !validFields[f.Field] {
			return fmt.Errorf("unsupported field %q at index %d", f.Field, i)
		}
		if f.Position == "" {
			f.Position = PosTopRight
		}
		if !validPositions[f.Position] {
			return fmt.Errorf("unsupported position %q for field %q", f.Position, f.Field)
		}
		if f.Align == "" {
			_, h := splitPosition(f.Position)
			f.Align = h
		}
		if !validAligns[f.Align] {
			return fmt.Errorf("unsupported align %q for field %q", f.Align, f.Field)
		}
		if f.Size == "" {
			f.Size = FontSizeMD
		}
		if !validFontSizes[f.Size] {
			return fmt.Errorf("unsupported font size %q for field %q", f.Size, f.Field)
		}
		if !validIcons[f.Icon] {
			return fmt.Errorf("unsupported icon %q for field %q", f.Icon, f.Field)
		}
		if f.MaxLines < 0 || f.MaxLines > 6 {
			return fmt.Errorf("max_lines must be between 0 and 6 for field %q", f.Field)
		}
		if f.MaxLines == 0 {
			f.MaxLines = 2
		}
	}
	return nil
}

// splitPosition decomposes a 3x3 anchor position into vertical ("top"|"middle"|"bottom")
// and horizontal ("left"|"center"|"right") parts.
func splitPosition(pos string) (v, h string) {
	parts := strings.SplitN(pos, "_", 2)
	if len(parts) != 2 {
		return "top", "left"
	}
	return parts[0], parts[1]
}

// DefaultTemplate returns the embedded default structured JSON template for entityType.
func DefaultTemplate(entityType string) (string, error) {
	switch entityType {
	case EntityItem, EntityProduct, EntityLocation:
		b, err := defaultTemplatesFS.ReadFile("templates/" + entityType + ".json")
		if err != nil {
			return "", err
		}
		return strings.TrimSpace(string(b)), nil
	default:
		return "", fmt.Errorf("unknown label entity type: %s", entityType)
	}
}

// DefaultTemplateStruct returns the parsed embedded default Template for entityType.
func DefaultTemplateStruct(entityType string) (Template, error) {
	raw, err := DefaultTemplate(entityType)
	if err != nil {
		return Template{}, err
	}
	return ParseAndValidateTemplate(raw)
}

var pwgMediaSizeRe = regexp.MustCompile(`(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)(mm|in)\b`)

// ParseMediaReady extracts physical dimensions in millimeters from an IPP media-ready
// keyword (e.g., "na_label_2.25x1.25in" or "om_label_62x29mm").
func ParseMediaReady(mediaReady string) (widthMM, heightMM float64, ok bool) {
	m := pwgMediaSizeRe.FindStringSubmatch(strings.ToLower(strings.TrimSpace(mediaReady)))
	if len(m) != 4 {
		return 0, 0, false
	}
	w, err1 := strconv.ParseFloat(m[1], 64)
	h, err2 := strconv.ParseFloat(m[2], 64)
	if err1 != nil || err2 != nil || w <= 0 || h <= 0 {
		return 0, 0, false
	}
	if m[3] == "in" {
		w *= 25.4
		h *= 25.4
	}
	return w, h, true
}
