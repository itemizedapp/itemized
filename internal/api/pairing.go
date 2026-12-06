package api

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"

	"itemized/internal/auth"
)

const (
	// Unambiguous Crockford-like 32-character uppercase alphabet (no 0/O, 1/I/L).
	pairingAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	pairingCodeLen  = 8

	pairingPendingTTL           = 5 * time.Minute
	pairingPickupTTL            = 60 * time.Second
	pairingExpiredRetentionTTL  = 5 * time.Minute
	pairingPollIntervalSec      = 2
	pairingMaxActive            = 100
	pairingMaxClientNameLen     = 100
	defaultPairingStartRateLim  = 20
	defaultPairingPollRateLim   = 60
	defaultPairingRateLimWindow = time.Minute
)

var (
	errPairingStoreFull      = errors.New("too many active pairing requests")
	errPairingNotFound       = errors.New("pairing request not found")
	errPairingExpired        = errors.New("pairing request expired")
	errPairingAlreadyDecided = errors.New("pairing request has already been completed")
	errPairingInvalidSecret  = errors.New("invalid pairing secret")
)

type pairingSession struct {
	userCode        string
	normalizedCode  string
	pollSecretHash  string
	clientName      string
	status          string // "pending", "approving", "approved", "denied"
	createdAt       time.Time
	expiresAt       time.Time
	pickupExpiresAt time.Time
	token           string
	tokenName       string
}

type pairingMetadata struct {
	UserCode   string `json:"user_code"`
	ClientName string `json:"client_name"`
	Status     string `json:"status"`
	ExpiresAt  string `json:"expires_at"`
}

type pairingPollResult struct {
	Status    string `json:"status"`
	Token     string `json:"token,omitempty"`
	TokenName string `json:"token_name,omitempty"`
}

type pairingStore struct {
	mu         sync.Mutex
	byCode     map[string]*pairingSession
	byPollHash map[string]*pairingSession
	nowFunc    func() time.Time
}

func newPairingStore() *pairingStore {
	return &pairingStore{
		byCode:     make(map[string]*pairingSession),
		byPollHash: make(map[string]*pairingSession),
		nowFunc:    time.Now,
	}
}

func normalizePairingCode(raw string) string {
	var b strings.Builder
	b.Grow(pairingCodeLen)
	for _, r := range strings.ToUpper(strings.TrimSpace(raw)) {
		if r == '-' || r == ' ' {
			continue
		}
		if !strings.ContainsRune(pairingAlphabet, r) {
			return ""
		}
		b.WriteRune(r)
	}
	if b.Len() != pairingCodeLen {
		return ""
	}
	return b.String()
}

func formatPairingCode(norm string) string {
	if len(norm) != pairingCodeLen {
		return norm
	}
	return norm[:4] + "-" + norm[4:]
}

func randomPairingCode() (string, error) {
	var buf [pairingCodeLen]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return "", err
	}
	var b strings.Builder
	b.Grow(pairingCodeLen)
	for _, v := range buf {
		b.WriteByte(pairingAlphabet[int(v)&31])
	}
	return b.String(), nil
}

func randomPollSecret() (string, error) {
	var buf [32]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf[:]), nil
}

func (ps *pairingStore) deleteLocked(entry *pairingSession) {
	delete(ps.byCode, entry.normalizedCode)
	delete(ps.byPollHash, entry.pollSecretHash)
	entry.token = ""
}

func (ps *pairingStore) isActiveLocked(entry *pairingSession, now time.Time) bool {
	if entry.status == "pending" || entry.status == "approving" {
		return !now.After(entry.expiresAt)
	}
	return !now.After(entry.pickupExpiresAt)
}

func (ps *pairingStore) pruneLocked(now time.Time) {
	for _, entry := range ps.byCode {
		if entry.status == "pending" {
			if now.After(entry.expiresAt.Add(pairingExpiredRetentionTTL)) {
				ps.deleteLocked(entry)
			}
			continue
		}
		if entry.status == "approving" {
			continue
		}
		if now.After(entry.pickupExpiresAt.Add(pairingExpiredRetentionTTL)) {
			ps.deleteLocked(entry)
		}
	}
}

func (ps *pairingStore) evictExpiredLocked(now time.Time) {
	for _, entry := range ps.byCode {
		if !ps.isActiveLocked(entry, now) && entry.status != "approving" {
			ps.deleteLocked(entry)
		}
	}
}

func (ps *pairingStore) Start(clientName string) (userCode, pollSecret string, expiresIn, interval int, err error) {
	ps.mu.Lock()
	defer ps.mu.Unlock()

	now := ps.nowFunc().UTC()
	ps.pruneLocked(now)

	activeCount := 0
	for _, entry := range ps.byCode {
		if ps.isActiveLocked(entry, now) {
			activeCount++
		}
	}
	if activeCount >= pairingMaxActive {
		return "", "", 0, 0, errPairingStoreFull
	}
	if len(ps.byCode) >= pairingMaxActive {
		ps.evictExpiredLocked(now)
	}

	var norm string
	for attempt := 0; attempt < 8; attempt++ {
		cand, genErr := randomPairingCode()
		if genErr != nil {
			return "", "", 0, 0, genErr
		}
		if _, exists := ps.byCode[cand]; !exists {
			norm = cand
			break
		}
	}
	if norm == "" {
		return "", "", 0, 0, errors.New("could not allocate pairing code")
	}

	secret, err := randomPollSecret()
	if err != nil {
		return "", "", 0, 0, err
	}

	displayCode := formatPairingCode(norm)
	secretHash := auth.HashToken(secret)
	entry := &pairingSession{
		userCode:       displayCode,
		normalizedCode: norm,
		pollSecretHash: secretHash,
		clientName:     clientName,
		status:         "pending",
		createdAt:      now,
		expiresAt:      now.Add(pairingPendingTTL),
	}
	ps.byCode[norm] = entry
	ps.byPollHash[secretHash] = entry

	return displayCode, secret, int(pairingPendingTTL.Seconds()), pairingPollIntervalSec, nil
}

func (ps *pairingStore) LookupByCode(rawCode string) (pairingMetadata, error) {
	norm := normalizePairingCode(rawCode)
	if norm == "" {
		return pairingMetadata{}, errPairingNotFound
	}

	ps.mu.Lock()
	defer ps.mu.Unlock()

	now := ps.nowFunc().UTC()
	ps.pruneLocked(now)

	entry, ok := ps.byCode[norm]
	if !ok {
		return pairingMetadata{}, errPairingNotFound
	}
	if !ps.isActiveLocked(entry, now) {
		return pairingMetadata{}, errPairingExpired
	}
	status := entry.status
	if status == "approving" {
		status = "pending"
	}
	return pairingMetadata{
		UserCode:   entry.userCode,
		ClientName: entry.clientName,
		Status:     status,
		ExpiresAt:  entry.expiresAt.Format(time.RFC3339),
	}, nil
}

func (ps *pairingStore) Approve(rawCode string, mint func(clientName string) (string, *auth.APIToken, error)) (string, *auth.APIToken, error) {
	norm := normalizePairingCode(rawCode)
	if norm == "" {
		return "", nil, errPairingNotFound
	}

	ps.mu.Lock()
	now := ps.nowFunc().UTC()
	ps.pruneLocked(now)
	entry, ok := ps.byCode[norm]
	if !ok {
		ps.mu.Unlock()
		return "", nil, errPairingNotFound
	}
	if entry.status != "pending" {
		ps.mu.Unlock()
		return "", nil, errPairingAlreadyDecided
	}
	if now.After(entry.expiresAt) {
		ps.mu.Unlock()
		return "", nil, errPairingExpired
	}
	entry.status = "approving"
	clientName := entry.clientName
	userCode := entry.userCode
	ps.mu.Unlock()

	rawToken, meta, err := mint(clientName)

	ps.mu.Lock()
	defer ps.mu.Unlock()

	if err != nil {
		if current, exists := ps.byCode[norm]; exists && current == entry && entry.status == "approving" {
			entry.status = "pending"
		}
		return "", nil, err
	}

	now = ps.nowFunc().UTC()
	entry.status = "approved"
	entry.token = rawToken
	entry.tokenName = meta.Name
	entry.pickupExpiresAt = now.Add(pairingPickupTTL)
	return userCode, meta, nil
}

func (ps *pairingStore) Deny(rawCode string) (string, error) {
	norm := normalizePairingCode(rawCode)
	if norm == "" {
		return "", errPairingNotFound
	}

	ps.mu.Lock()
	defer ps.mu.Unlock()

	now := ps.nowFunc().UTC()
	ps.pruneLocked(now)

	entry, ok := ps.byCode[norm]
	if !ok {
		return "", errPairingNotFound
	}
	if entry.status != "pending" {
		return "", errPairingAlreadyDecided
	}
	if now.After(entry.expiresAt) {
		return "", errPairingExpired
	}
	entry.status = "denied"
	entry.pickupExpiresAt = now.Add(pairingPickupTTL)
	return entry.userCode, nil
}

func (ps *pairingStore) Poll(pollSecret string) (pairingPollResult, error) {
	secret := strings.TrimSpace(pollSecret)
	if secret == "" {
		return pairingPollResult{}, errPairingInvalidSecret
	}
	hash := auth.HashToken(secret)

	ps.mu.Lock()
	defer ps.mu.Unlock()

	now := ps.nowFunc().UTC()
	ps.pruneLocked(now)

	entry, ok := ps.byPollHash[hash]
	if !ok || subtle.ConstantTimeCompare([]byte(entry.pollSecretHash), []byte(hash)) != 1 {
		return pairingPollResult{}, errPairingInvalidSecret
	}

	switch entry.status {
	case "pending", "approving":
		if now.After(entry.expiresAt) {
			ps.deleteLocked(entry)
			return pairingPollResult{Status: "expired"}, nil
		}
		return pairingPollResult{Status: "pending"}, nil
	case "denied":
		ps.deleteLocked(entry)
		return pairingPollResult{Status: "denied"}, nil
	case "approved":
		if now.After(entry.pickupExpiresAt) {
			ps.deleteLocked(entry)
			return pairingPollResult{Status: "expired"}, nil
		}
		res := pairingPollResult{
			Status:    "approved",
			Token:     entry.token,
			TokenName: entry.tokenName,
		}
		ps.deleteLocked(entry)
		return res, nil
	default:
		ps.deleteLocked(entry)
		return pairingPollResult{Status: "expired"}, nil
	}
}

func (s *Server) pairingRateLimitIP(r *http.Request) string {
	trustForwarded := s.TrustProxy && (!s.isHomeAssistantMode() || s.peerTrustedByHA(r))
	return clientIP(r, trustForwarded)
}

func (s *Server) handleStartPairing(w http.ResponseWriter, r *http.Request) {
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "disabled in demo mode")
		return
	}
	if s.PairingStartLimiter != nil && !s.PairingStartLimiter.Allow("ip:"+s.pairingRateLimitIP(r)) {
		writeError(w, http.StatusTooManyRequests, "too many pairing requests; try again later")
		return
	}

	var req struct {
		ClientName string `json:"client_name"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	clientName := strings.TrimSpace(req.ClientName)
	if clientName == "" || len(clientName) > pairingMaxClientNameLen {
		writeError(w, http.StatusUnprocessableEntity, "client_name must be between 1 and 100 characters")
		return
	}

	userCode, pollSecret, expiresIn, interval, err := s.Pairing.Start(clientName)
	if errors.Is(err, errPairingStoreFull) {
		writeError(w, http.StatusTooManyRequests, "too many active pairing requests; try again shortly")
		return
	}
	if err != nil {
		writeInternalError(w, "start pairing", err)
		return
	}

	writeJSON(w, http.StatusCreated, map[string]any{
		"user_code":         userCode,
		"poll_secret":       pollSecret,
		"verification_path": "/pair/" + userCode,
		"expires_in":        expiresIn,
		"interval":          interval,
	})
}

func (s *Server) handlePollPairing(w http.ResponseWriter, r *http.Request) {
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "disabled in demo mode")
		return
	}
	if s.PairingPollLimiter != nil && !s.PairingPollLimiter.Allow("ip:"+s.pairingRateLimitIP(r)) {
		writeError(w, http.StatusTooManyRequests, "too many pairing poll requests; slow down")
		return
	}

	var req struct {
		PollSecret string `json:"poll_secret"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	res, err := s.Pairing.Poll(req.PollSecret)
	if errors.Is(err, errPairingInvalidSecret) {
		writeError(w, http.StatusUnauthorized, "invalid pairing secret")
		return
	}
	if err != nil {
		writeInternalError(w, "poll pairing", err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleGetPairing(w http.ResponseWriter, r *http.Request) {
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "disabled in demo mode")
		return
	}
	meta, err := s.Pairing.LookupByCode(r.PathValue("code"))
	if errors.Is(err, errPairingNotFound) || errors.Is(err, errPairingExpired) {
		writeError(w, http.StatusNotFound, "pairing request not found or expired")
		return
	}
	if err != nil {
		writeInternalError(w, "get pairing", err)
		return
	}
	writeJSON(w, http.StatusOK, meta)
}

func (s *Server) handleApprovePairing(w http.ResponseWriter, r *http.Request) {
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "disabled in demo mode")
		return
	}
	u := auth.UserFromContext(r.Context())
	if u == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	userCode, meta, err := s.Pairing.Approve(r.PathValue("code"), func(clientName string) (string, *auth.APIToken, error) {
		return s.Auth.CreateAPIToken(r.Context(), u.ID, clientName, nil)
	})
	if errors.Is(err, errPairingNotFound) || errors.Is(err, errPairingExpired) {
		writeError(w, http.StatusNotFound, "pairing request not found or expired")
		return
	}
	if errors.Is(err, errPairingAlreadyDecided) {
		writeError(w, http.StatusConflict, "pairing request has already been decided")
		return
	}
	if err != nil {
		writeInternalError(w, "approve pairing", err)
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"user_code":      userCode,
		"status":         "approved",
		"token_metadata": meta,
	})
}

func (s *Server) handleDenyPairing(w http.ResponseWriter, r *http.Request) {
	if s.DemoMode {
		writeError(w, http.StatusForbidden, "disabled in demo mode")
		return
	}
	userCode, err := s.Pairing.Deny(r.PathValue("code"))
	if errors.Is(err, errPairingNotFound) || errors.Is(err, errPairingExpired) {
		writeError(w, http.StatusNotFound, "pairing request not found or expired")
		return
	}
	if errors.Is(err, errPairingAlreadyDecided) {
		writeError(w, http.StatusConflict, "pairing request has already been decided")
		return
	}
	if err != nil {
		writeInternalError(w, "deny pairing", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user_code": userCode,
		"status":    "denied",
	})
}
