// Package fonts provides embedded open-source sans-serif TrueType fonts
// (Go Regular and Go Bold) for pure-Go label rasterization.
package fonts

import (
	"sync"

	"golang.org/x/image/font/gofont/gobold"
	"golang.org/x/image/font/gofont/goregular"
	"golang.org/x/image/font/opentype"
)

var (
	parseOnce   sync.Once
	regularFont *opentype.Font
	boldFont    *opentype.Font
	parseErr    error
)

func load() (*opentype.Font, *opentype.Font, error) {
	parseOnce.Do(func() {
		regularFont, parseErr = opentype.Parse(goregular.TTF)
		if parseErr != nil {
			return
		}
		boldFont, parseErr = opentype.Parse(gobold.TTF)
	})
	return regularFont, boldFont, parseErr
}

// Regular returns the parsed regular sans-serif OpenType font.
func Regular() (*opentype.Font, error) {
	reg, _, err := load()
	return reg, err
}

// Bold returns the parsed bold sans-serif OpenType font.
func Bold() (*opentype.Font, error) {
	_, bold, err := load()
	return bold, err
}
