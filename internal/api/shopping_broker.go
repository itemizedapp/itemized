package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"time"
)

// ShoppingEvent is broadcast over SSE whenever a shopping session changes.
type ShoppingEvent struct {
	Type      string `json:"type"`
	SessionID int64  `json:"session_id"`
	Phase     string `json:"phase,omitempty"`
	Timestamp string `json:"timestamp"`
}

// ShoppingBroker manages in-memory SSE subscribers keyed by shopping session ID.
type ShoppingBroker struct {
	mu   sync.RWMutex
	subs map[int64]map[chan ShoppingEvent]struct{}
}

func newShoppingBroker() *ShoppingBroker {
	return &ShoppingBroker{
		subs: make(map[int64]map[chan ShoppingEvent]struct{}),
	}
}

func (b *ShoppingBroker) Subscribe(sessionID int64) chan ShoppingEvent {
	ch := make(chan ShoppingEvent, 16)
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.subs[sessionID] == nil {
		b.subs[sessionID] = make(map[chan ShoppingEvent]struct{})
	}
	b.subs[sessionID][ch] = struct{}{}
	return ch
}

func (b *ShoppingBroker) Unsubscribe(sessionID int64, ch chan ShoppingEvent) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if m, ok := b.subs[sessionID]; ok {
		delete(m, ch)
		if len(m) == 0 {
			delete(b.subs, sessionID)
		}
	}
}

func (b *ShoppingBroker) Publish(sessionID int64, eventType, phase string) {
	ev := ShoppingEvent{
		Type:      eventType,
		SessionID: sessionID,
		Phase:     phase,
		Timestamp: time.Now().UTC().Format(time.RFC3339Nano),
	}
	b.mu.RLock()
	defer b.mu.RUnlock()
	for ch := range b.subs[sessionID] {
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

func (s *Server) handleShoppingSessionEvents(w http.ResponseWriter, r *http.Request) {
	sessionID, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid session id")
		return
	}
	var exists int
	if err := s.DB.QueryRowContext(r.Context(), `SELECT COUNT(1) FROM shopping_sessions WHERE id = ?`, sessionID).Scan(&exists); err != nil || exists == 0 {
		writeError(w, http.StatusNotFound, "shopping session not found")
		return
	}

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

	ch := s.ShoppingBroker.Subscribe(sessionID)
	defer s.ShoppingBroker.Unsubscribe(sessionID, ch)

	// Initial comment so clients and proxies establish the stream immediately.
	_, _ = fmt.Fprintf(w, ": connected session=%d\n\n", sessionID)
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
