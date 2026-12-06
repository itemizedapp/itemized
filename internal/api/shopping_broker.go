package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"time"
)

// ShoppingEvent is broadcast over SSE whenever household shopping state changes.
type ShoppingEvent struct {
	Type      string `json:"type"`
	Timestamp string `json:"timestamp"`
}

// ShoppingBroker manages in-memory household-wide SSE subscribers.
type ShoppingBroker struct {
	mu   sync.RWMutex
	subs map[chan ShoppingEvent]struct{}
}

func newShoppingBroker() *ShoppingBroker {
	return &ShoppingBroker{
		subs: make(map[chan ShoppingEvent]struct{}),
	}
}

func (b *ShoppingBroker) Subscribe() chan ShoppingEvent {
	ch := make(chan ShoppingEvent, 16)
	b.mu.Lock()
	defer b.mu.Unlock()
	b.subs[ch] = struct{}{}
	return ch
}

func (b *ShoppingBroker) Unsubscribe(ch chan ShoppingEvent) {
	b.mu.Lock()
	defer b.mu.Unlock()
	delete(b.subs, ch)
}

func (b *ShoppingBroker) Publish(eventType string) {
	if b == nil {
		return
	}
	ev := ShoppingEvent{
		Type:      eventType,
		Timestamp: time.Now().UTC().Format(time.RFC3339Nano),
	}
	b.mu.RLock()
	defer b.mu.RUnlock()
	for ch := range b.subs {
		select {
		case ch <- ev:
		default:
			// Slow subscriber; drop oldest and enqueue latest state signal.
			select {
			case <-ch:
			default:
			}
			select {
			case ch <- ev:
			default:
			}
		}
	}
}

func (s *Server) handleShoppingEvents(w http.ResponseWriter, r *http.Request) {
	serveSSEStream(w, r, s.ShoppingBroker)
}

func serveSSEStream(w http.ResponseWriter, r *http.Request, broker *ShoppingBroker) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, http.StatusInternalServerError, "streaming unsupported")
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	ch := broker.Subscribe()
	defer broker.Unsubscribe(ch)

	// Initial comment so clients and proxies establish the stream immediately.
	_, _ = fmt.Fprint(w, ": connected\n\n")
	flusher.Flush()

	ticker := time.NewTicker(25 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case ev := <-ch:
			data, err := json.Marshal(ev)
			if err != nil {
				continue
			}
			_, _ = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", ev.Type, data)
			flusher.Flush()
		case <-ticker.C:
			_, _ = fmt.Fprint(w, ": ping\n\n")
			flusher.Flush()
		}
	}
}
