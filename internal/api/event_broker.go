package api

import "net/http"

const (
	EventInventoryChanged    = "inventory.changed"
	EventShoppingListChanged = "shopping_list.changed"
)

// EventBroker broadcasts household-wide invalidation events over GET /api/events.
type EventBroker = ShoppingBroker

func newEventBroker() *EventBroker {
	return newShoppingBroker()
}

func (s *Server) handleEvents(w http.ResponseWriter, r *http.Request) {
	serveSSEStream(w, r, s.EventBroker)
}

func (s *Server) publishInventoryChanged() {
	if s.EventBroker != nil {
		s.EventBroker.Publish(EventInventoryChanged)
	}
}

func (s *Server) publishShoppingChanged(shoppingEvent string) {
	if s.ShoppingBroker != nil && shoppingEvent != "" {
		s.ShoppingBroker.Publish(shoppingEvent)
	}
	if s.EventBroker != nil {
		s.EventBroker.Publish(EventShoppingListChanged)
	}
}
