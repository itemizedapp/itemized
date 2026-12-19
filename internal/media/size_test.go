package media

import "testing"

func TestParseByteSize(t *testing.T) {
	tests := []struct {
		in   string
		want int64
		ok   bool
	}{
		{"1", 1, true},
		{"2097152", 2097152, true},
		{" 42 B ", 42, true},
		{"5mb", 5_000_000, true},
		{"5MB", 5_000_000, true},
		{"5M", 5_000_000, true},
		{"500kb", 500_000, true},
		{"500K", 500_000, true},
		{"10MiB", 10 << 20, true},
		{"2mib", 2 << 20, true},
		{"3GiB", 3 << 30, true},
		{"2G", 2_000_000_000, true},
		{"1KiB", 1024, true},
		{"5MB ", 5_000_000, true},
		{"", 0, false},
		{"   ", 0, false},
		{"0", 0, false},
		{"0MB", 0, false},
		{"-5MB", 0, false},
		{"+5MB", 0, false},
		{"abc", 0, false},
		{"5TB", 0, false},
		{"5.5MB", 0, false},
		{"99999999999999999999", 0, false},
		{"9223372036854775807G", 0, false},
		{"MB", 0, false},
	}
	for _, tt := range tests {
		got, err := ParseByteSize(tt.in)
		if tt.ok {
			if err != nil {
				t.Errorf("ParseByteSize(%q) error: %v", tt.in, err)
				continue
			}
			if got != tt.want {
				t.Errorf("ParseByteSize(%q) = %d, want %d", tt.in, got, tt.want)
			}
		} else if err == nil {
			t.Errorf("ParseByteSize(%q) = %d, want error", tt.in, got)
		}
	}
}
