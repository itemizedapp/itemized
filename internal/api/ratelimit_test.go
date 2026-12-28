package api

import (
	"testing"
	"time"
)

func TestLoginRateLimiterReservationReleasesWithoutCharge(t *testing.T) {
	now := time.Now()
	l := newLoginRateLimiter(1, time.Minute)
	l.nowFunc = func() time.Time { return now }

	for i := 0; i < 3; i++ {
		if !l.Acquire("client:one|ip:1.2.3.4") {
			t.Fatal("released reservation consumed the failure budget")
		}
		if l.Acquire("client:one|ip:1.2.3.4") {
			t.Fatal("concurrent reservation exceeded the budget")
		}
		l.Release("client:one|ip:1.2.3.4", false)
	}
	if !l.Acquire("client:one|ip:1.2.3.4") {
		t.Fatal("budget unavailable before charged failure")
	}
	l.Release("client:one|ip:1.2.3.4", true)
	if l.Acquire("client:one|ip:1.2.3.4") {
		t.Fatal("charged budget remained available")
	}
	if !l.Acquire("client:two|ip:1.2.3.4") {
		t.Fatal("one client consumed another client's budget")
	}
	l.Release("client:two|ip:1.2.3.4", false)
}

func TestLoginRateLimiterAllowNChargesTokensAtomically(t *testing.T) {
	now := time.Now()
	l := newLoginRateLimiter(5, time.Minute)
	l.nowFunc = func() time.Time { return now }

	if !l.AllowN("ip:1.2.3.4", 2) {
		t.Fatalf("expected first 2-token charge to pass")
	}
	if l.AllowN("ip:1.2.3.4", 4) {
		t.Fatalf("expected 4-token charge to exceed remaining 3 tokens")
	}
	// The rejected charge must not consume the remaining allowance.
	if !l.AllowN("ip:1.2.3.4", 3) {
		t.Fatalf("expected remaining 3 tokens to still be available")
	}
	if l.AllowN("ip:1.2.3.4", 1) {
		t.Fatalf("expected budget to be exhausted")
	}

	// A different key has its own budget.
	if !l.AllowN("ip:5.6.7.8", 5) {
		t.Fatalf("expected independent key to have a full budget")
	}

	// Allowance refreshes after the window elapses.
	now = now.Add(time.Minute + time.Second)
	if !l.AllowN("ip:1.2.3.4", 5) {
		t.Fatalf("expected allowance to reset after the window")
	}
}
