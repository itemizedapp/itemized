package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"itemized/internal/auth"
	"itemized/internal/demo"
	"itemized/internal/media"
)

var (
	testPNG  = append([]byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 'I', 'H', 'D', 'R'}, bytes.Repeat([]byte{0}, 32)...)
	testJPG  = append([]byte{0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 'J', 'F', 'I', 'F', 0x00}, bytes.Repeat([]byte{0}, 32)...)
	testWebP = append([]byte("RIFF\x24\x00\x00\x00WEBPVP8 "), bytes.Repeat([]byte{0}, 32)...)
)

func uploadImageRequest(t *testing.T, h http.Handler, path, filename string, data []byte, bearer string) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	fw, err := mw.CreateFormFile("file", filename)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := fw.Write(data); err != nil {
		t.Fatal(err)
	}
	if err := mw.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPost, path, &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func setupImageTestServer(t *testing.T) (*Server, http.Handler, string, string) {
	t.Helper()
	srv, h, _, tok, patTok := setupCustomFieldsTestServer(t)
	srv.MediaStore = media.NewMemoryStore()
	return srv, h, tok, patTok
}

func createTestCategoryAndLocation(t *testing.T, h http.Handler, tok, catName, locName string) (int64, int64) {
	t.Helper()
	rec := doReq(t, h, http.MethodPost, "/api/categories", map[string]any{"name": catName}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create category: %d %s", rec.Code, rec.Body.String())
	}
	var catResp struct{ Category Category }
	_ = json.Unmarshal(rec.Body.Bytes(), &catResp)

	rec = doReq(t, h, http.MethodPost, "/api/locations", map[string]any{"name": locName}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create location: %d %s", rec.Code, rec.Body.String())
	}
	var locResp struct{ Location Location }
	_ = json.Unmarshal(rec.Body.Bytes(), &locResp)
	return catResp.Category.ID, locResp.Location.ID
}

func createTestImageField(t *testing.T, h http.Handler, tok string, catID int64, body map[string]any) CategoryCustomField {
	t.Helper()
	rec := doReq(t, h, http.MethodPost, fmt.Sprintf("/api/categories/%d/fields", catID), body, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create image field: %d %s", rec.Code, rec.Body.String())
	}
	var resp struct{ Field CategoryCustomField }
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	return resp.Field
}

func uploadTestImage(t *testing.T, h http.Handler, tok string, data []byte) string {
	t.Helper()
	rec := uploadImageRequest(t, h, "/api/custom-field-images", "photo.png", data, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("upload image: %d %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Image struct {
			ID        string `json:"id"`
			MIMEType  string `json:"mime_type"`
			SizeBytes int64  `json:"size_bytes"`
		} `json:"image"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode upload: %v", err)
	}
	if !media.IsValidID(resp.Image.ID) {
		t.Fatalf("uploaded id %q is not a valid media id", resp.Image.ID)
	}
	return resp.Image.ID
}

func TestCustomFieldImageUploadRetrievalAndValidation(t *testing.T) {
	srv, h, tok, patTok := setupImageTestServer(t)

	rec := doReq(t, h, http.MethodGet, "/api/auth/status", nil, "")
	var status map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &status)
	if status["media_uploads_enabled"] != true {
		t.Fatalf("media_uploads_enabled = %v, want true", status["media_uploads_enabled"])
	}
	if status["media_max_file_size"] != float64(media.DefaultMaxFileSize) {
		t.Fatalf("media_max_file_size = %v, want %d", status["media_max_file_size"], media.DefaultMaxFileSize)
	}

	catID, _ := createTestCategoryAndLocation(t, h, tok, "Food", "Pantry")
	field := createTestImageField(t, h, tok, catID, map[string]any{
		"name": "Cooking Instructions", "scope": "product", "field_type": "image",
	})
	if field.Key != "cooking_instructions" || field.FieldType != "image" {
		t.Fatalf("unexpected image field: %+v", field)
	}

	// Upload JPEG, PNG, and WebP.
	for _, tc := range []struct {
		name string
		data []byte
		mime string
	}{
		{"photo.png", testPNG, "image/png"},
		{"photo.jpg", testJPG, "image/jpeg"},
		{"photo.webp", testWebP, "image/webp"},
	} {
		rec := uploadImageRequest(t, h, "/api/custom-field-images", tc.name, tc.data, tok)
		if rec.Code != http.StatusCreated {
			t.Fatalf("upload %s: %d %s", tc.name, rec.Code, rec.Body.String())
		}
		var resp struct {
			Image struct {
				ID        string `json:"id"`
				MIMEType  string `json:"mime_type"`
				SizeBytes int64  `json:"size_bytes"`
			} `json:"image"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &resp)
		if resp.Image.MIMEType != tc.mime || resp.Image.SizeBytes != int64(len(tc.data)) || !media.IsValidID(resp.Image.ID) {
			t.Fatalf("unexpected upload response for %s: %+v", tc.name, resp.Image)
		}
	}

	// Reject SVG, spoofed extensions, and empty uploads without storing anything.
	var beforeCount int
	_ = srv.DB.QueryRow(`SELECT COUNT(1) FROM custom_field_images`).Scan(&beforeCount)
	rejects := []struct {
		name string
		data []byte
	}{
		{"photo.svg", []byte(`<svg xmlns="http://www.w3.org/2000/svg"></svg>`)},
		{"photo.jpg", []byte("this is plain text pretending to be a jpeg")},
		{"empty.png", nil},
	}
	for _, tc := range rejects {
		rec := uploadImageRequest(t, h, "/api/custom-field-images", tc.name, tc.data, tok)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("upload %s = %d, want 422 (%s)", tc.name, rec.Code, rec.Body.String())
		}
	}
	var afterCount int
	_ = srv.DB.QueryRow(`SELECT COUNT(1) FROM custom_field_images`).Scan(&afterCount)
	if afterCount != beforeCount {
		t.Fatalf("rejected uploads persisted rows: before=%d after=%d", beforeCount, afterCount)
	}

	// Max file size enforcement.
	srv.MediaMaxFileSize = 64
	oversized := append(append([]byte{}, testPNG...), bytes.Repeat([]byte{'x'}, 200)...)
	rec = uploadImageRequest(t, h, "/api/custom-field-images", "big.png", oversized, tok)
	if rec.Code != http.StatusRequestEntityTooLarge && rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("oversized upload = %d, want 413 or 422: %s", rec.Code, rec.Body.String())
	}
	srv.MediaMaxFileSize = media.DefaultMaxFileSize

	// Unauthenticated access rejected.
	rec = uploadImageRequest(t, h, "/api/custom-field-images", "photo.png", testPNG, "")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated upload = %d, want 401", rec.Code)
	}

	// Upload and fetch non-sensitive image: PAT allowed with immutable cache headers.
	imgID := uploadTestImage(t, h, tok, testPNG)
	rec = httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/custom-field-images/"+imgID, nil)
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated GET image = %d, want 401", rec.Code)
	}
	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/api/custom-field-images/"+imgID, nil)
	req.Header.Set("Authorization", "Bearer "+patTok)
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), testPNG) {
		t.Fatalf("PAT GET non-sensitive image = %d", rec.Code)
	}
	if got := rec.Header().Get("Content-Type"); got != "image/png" {
		t.Fatalf("Content-Type = %q", got)
	}
	if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Fatalf("X-Content-Type-Options = %q", got)
	}
	if got := rec.Header().Get("Content-Security-Policy"); got != "default-src 'none'" {
		t.Fatalf("Content-Security-Policy = %q", got)
	}
	if got := rec.Header().Get("Cache-Control"); got != "private, max-age=86400, immutable" {
		t.Fatalf("Cache-Control = %q", got)
	}

	rec = doReq(t, h, http.MethodGet, "/api/custom-field-images/0123456789abcdef0123456789abcdef", nil, tok)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("missing image = %d, want 404", rec.Code)
	}
	rec = doReq(t, h, http.MethodGet, "/api/custom-field-images/not-a-valid-id", nil, tok)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("invalid image id = %d, want 404", rec.Code)
	}
}

func TestCustomFieldImageReferencesSharingAndCleanup(t *testing.T) {
	srv, h, tok, _ := setupImageTestServer(t)
	catID, locID := createTestCategoryAndLocation(t, h, tok, "Food", "Pantry")
	createTestImageField(t, h, tok, catID, map[string]any{"name": "Cooking Instructions", "scope": "product", "field_type": "image"})
	createTestImageField(t, h, tok, catID, map[string]any{"name": "Label Photo", "scope": "item", "field_type": "image"})

	imgA := uploadTestImage(t, h, tok, testPNG)
	imgB := uploadTestImage(t, h, tok, testJPG)
	imgUnknown := "0123456789abcdef0123456789abcdef"

	// Unknown image ID rejected with 422 on create.
	rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Meal", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
		"custom_fields": map[string]any{"cooking_instructions": imgUnknown},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("unknown image id create = %d, want 422: %s", rec.Code, rec.Body.String())
	}
	// Non-string rejected with 422.
	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Meal", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
		"custom_fields": map[string]any{"cooking_instructions": 12345},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("non-string image id create = %d, want 422: %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Meal", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
		"custom_fields": map[string]any{"cooking_instructions": imgA},
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product with image: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	prodID := prodResp.Product.ID
	if prodResp.Product.CustomFields["cooking_instructions"] != imgA {
		t.Fatalf("product custom fields = %+v, want image id %s", prodResp.Product.CustomFields, imgA)
	}

	// Unknown image id rejected on PATCH without modifying the stored value.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", prodID), map[string]any{
		"name": "Meal", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
		"custom_fields": map[string]any{"cooking_instructions": "nonexistent-id"},
	}, tok)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("unknown image id patch = %d, want 422: %s", rec.Code, rec.Body.String())
	}

	// Replace imgA with imgB; imgA becomes unreferenced and is reclaimed.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", prodID), map[string]any{
		"name": "Meal", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
		"custom_fields": map[string]any{"cooking_instructions": imgB},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("replace image: %d %s", rec.Code, rec.Body.String())
	}
	assertImageGone(t, srv, imgA)
	assertImagePresent(t, srv, imgB)

	// Clear reference; imgB is reclaimed.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/products/%d", prodID), map[string]any{
		"name": "Meal", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
		"custom_fields": map[string]any{"cooking_instructions": nil},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("clear image: %d %s", rec.Code, rec.Body.String())
	}
	assertImageGone(t, srv, imgB)

	// Multi-quantity purchase shares one image reference across all created items.
	imgShared := uploadTestImage(t, h, tok, testWebP)
	rec = doReq(t, h, http.MethodPost, "/api/workflows/purchase", map[string]any{
		"product_id": prodID, "location_id": locID, "quantity": 3, "label_print_mode": "none",
		"custom_fields": map[string]any{"label_photo": imgShared},
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("multi-quantity purchase: %d %s", rec.Code, rec.Body.String())
	}
	var purchaseResp struct{ Items []Item }
	_ = json.Unmarshal(rec.Body.Bytes(), &purchaseResp)
	if len(purchaseResp.Items) != 3 {
		t.Fatalf("created %d items, want 3", len(purchaseResp.Items))
	}
	for _, it := range purchaseResp.Items {
		if it.CustomFields["label_photo"] != imgShared {
			t.Fatalf("item %d custom fields = %+v, want shared image", it.ID, it.CustomFields)
		}
	}
	var refCount int
	if err := srv.DB.QueryRow(`SELECT COUNT(1) FROM item_custom_field_values WHERE value_image_id = ?`, imgShared).Scan(&refCount); err != nil || refCount != 3 {
		t.Fatalf("shared references = %d err=%v, want 3", refCount, err)
	}

	// Clearing one reference preserves the shared blob.
	rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", purchaseResp.Items[0].ID), map[string]any{
		"custom_fields": map[string]any{"label_photo": nil},
	}, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("clear first item image: %d %s", rec.Code, rec.Body.String())
	}
	assertImagePresent(t, srv, imgShared)

	// Clearing remaining references reclaims metadata and blob.
	for _, it := range purchaseResp.Items[1:] {
		rec = doReq(t, h, http.MethodPatch, fmt.Sprintf("/api/items/%d", it.ID), map[string]any{
			"custom_fields": map[string]any{"label_photo": ""},
		}, tok)
		if rec.Code != http.StatusOK {
			t.Fatalf("clear item %d image: %d %s", it.ID, rec.Code, rec.Body.String())
		}
	}
	assertImageGone(t, srv, imgShared)
}

func assertImagePresent(t *testing.T, srv *Server, id string) {
	t.Helper()
	var count int
	if err := srv.DB.QueryRow(`SELECT COUNT(1) FROM custom_field_images WHERE id = ?`, id).Scan(&count); err != nil || count != 1 {
		t.Fatalf("image %s metadata count = %d err=%v, want 1", id, count, err)
	}
	rc, err := srv.MediaStore.Open(context.Background(), id)
	if err != nil {
		t.Fatalf("image %s blob missing: %v", id, err)
	}
	_ = rc.Close()
}

func assertImageGone(t *testing.T, srv *Server, id string) {
	t.Helper()
	var count int
	if err := srv.DB.QueryRow(`SELECT COUNT(1) FROM custom_field_images WHERE id = ?`, id).Scan(&count); err != nil || count != 0 {
		t.Fatalf("image %s metadata count = %d err=%v, want 0", id, count, err)
	}
	if _, err := srv.MediaStore.Open(context.Background(), id); !errors.Is(err, media.ErrNotFound) {
		t.Fatalf("image %s blob still present or unexpected error: %v", id, err)
	}
}

func TestCustomFieldImageSensitiveAccessAndMasking(t *testing.T) {
	_, h, tok, patTok := setupImageTestServer(t)
	catID, locID := createTestCategoryAndLocation(t, h, tok, "Cards", "Wallet")
	createTestImageField(t, h, tok, catID, map[string]any{"name": "Cooking Instructions", "scope": "product", "field_type": "image"})
	createTestImageField(t, h, tok, catID, map[string]any{"name": "Serial Photo", "scope": "product", "field_type": "image", "sensitive": true})

	publicImg := uploadTestImage(t, h, tok, testPNG)
	secretImg := uploadTestImage(t, h, tok, testJPG)

	rec := doReq(t, h, http.MethodPost, "/api/products", map[string]any{
		"name": "Gift Card", "category_id": catID, "default_location_id": locID, "label_print_mode": "none",
		"custom_fields": map[string]any{"cooking_instructions": publicImg, "serial_photo": secretImg},
	}, tok)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create product: %d %s", rec.Code, rec.Body.String())
	}
	var prodResp struct{ Product Product }
	_ = json.Unmarshal(rec.Body.Bytes(), &prodResp)
	prodID := prodResp.Product.ID

	// Default product detail omits sensitive image id but reports populated key.
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d", prodID), nil, tok)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET product: %d %s", rec.Code, rec.Body.String())
	}
	var detail map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	product := detail["product"].(map[string]any)
	cf, _ := product["custom_fields"].(map[string]any)
	if cf["cooking_instructions"] != publicImg {
		t.Fatalf("non-sensitive image missing: %+v", cf)
	}
	if _, exists := cf["serial_photo"]; exists {
		t.Fatalf("sensitive image id leaked in default detail: %+v", cf)
	}
	sfs, _ := product["sensitive_fields_set"].([]any)
	foundSensitiveKey := false
	for _, v := range sfs {
		if v == "serial_photo" {
			foundSensitiveKey = true
		}
	}
	if !foundSensitiveKey {
		t.Fatalf("sensitive_fields_set missing serial_photo: %+v", product["sensitive_fields_set"])
	}

	// Interactive reveal returns the opaque image id; PAT is denied.
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d?include_sensitive=true", prodID), nil, tok)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), secretImg) {
		t.Fatalf("reveal sensitive image id failed: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodGet, fmt.Sprintf("/api/products/%d?include_sensitive=true", prodID), nil, patTok)
	if rec.Code != http.StatusForbidden || strings.Contains(rec.Body.String(), secretImg) {
		t.Fatalf("PAT reveal expected 403 without id, got %d %s", rec.Code, rec.Body.String())
	}

	// PAT denied sensitive image bytes.
	rec = doReq(t, h, http.MethodGet, "/api/custom-field-images/"+secretImg, nil, patTok)
	if rec.Code != http.StatusForbidden || bytes.Contains(rec.Body.Bytes(), testJPG) {
		t.Fatalf("PAT sensitive image expected 403 without bytes, got %d", rec.Code)
	}

	// Interactive session fetches sensitive bytes with no-store.
	rec = httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/custom-field-images/"+secretImg, nil)
	req.Header.Set("Authorization", "Bearer "+tok)
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), testJPG) {
		t.Fatalf("sensitive image fetch = %d", rec.Code)
	}
	if got := rec.Header().Get("Cache-Control"); got != "private, no-store" {
		t.Fatalf("sensitive Cache-Control = %q", got)
	}
	if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Fatalf("sensitive X-Content-Type-Options = %q", got)
	}
	if got := rec.Header().Get("Content-Security-Policy"); got != "default-src 'none'" {
		t.Fatalf("sensitive CSP = %q", got)
	}
}

func TestCustomFieldImageDemoMode(t *testing.T) {
	srv, h, _, _ := setupImageTestServer(t)
	if _, err := srv.Auth.CreateUser(context.Background(), demo.DemoAdminEmail, "password123", auth.RoleAdmin); err != nil {
		t.Fatalf("create demo admin: %v", err)
	}
	srv.EnableDemoMode(nil)

	rec := doReq(t, h, http.MethodGet, "/api/auth/status", nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("demo auth status = %d %s", rec.Code, rec.Body.String())
	}
	var status map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &status)
	if status["media_uploads_enabled"] != false {
		t.Fatalf("demo media_uploads_enabled = %v, want false", status["media_uploads_enabled"])
	}
	if status["media_max_file_size"] != float64(media.DefaultMaxFileSize) {
		t.Fatalf("demo media_max_file_size = %v", status["media_max_file_size"])
	}

	rec = uploadImageRequest(t, h, "/api/custom-field-images", "photo.png", testPNG, "")
	if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), "disabled in demo mode") {
		t.Fatalf("demo upload = %d %s, want 403 disabled in demo mode", rec.Code, rec.Body.String())
	}
	var count int
	_ = srv.DB.QueryRow(`SELECT COUNT(1) FROM custom_field_images`).Scan(&count)
	if count != 0 {
		t.Fatalf("demo mode persisted %d image rows", count)
	}
}

func TestCustomFieldImageOrphanGC(t *testing.T) {
	srv, h, tok, _ := setupImageTestServer(t)
	oldID := uploadTestImage(t, h, tok, testPNG)
	recentID := uploadTestImage(t, h, tok, testJPG)
	oldTime := time.Now().UTC().Add(-25 * time.Hour).Format(time.RFC3339)
	if _, err := srv.DB.Exec(`UPDATE custom_field_images SET created_at = ? WHERE id = ?`, oldTime, oldID); err != nil {
		t.Fatal(err)
	}
	if err := srv.CleanupOrphanMedia(context.Background(), 24*time.Hour); err != nil {
		t.Fatalf("CleanupOrphanMedia: %v", err)
	}
	assertImageGone(t, srv, oldID)
	assertImagePresent(t, srv, recentID)
}

func TestCustomFieldImageSubpath(t *testing.T) {
	srv, h := newSubpathServer(t, "/itemized", false)
	srv.MediaStore = media.NewMemoryStore()
	const prefix = "/itemized"

	rec := doReq(t, h, http.MethodPost, prefix+"/api/auth/setup", map[string]any{
		"email": "admin@home.local", "password": "password123",
	}, "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("setup: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, prefix+"/api/auth/login", map[string]any{
		"email": "admin@home.local", "password": "password123", "mode": "bearer",
	}, "")
	var login struct{ Token string }
	_ = json.Unmarshal(rec.Body.Bytes(), &login)

	rec = uploadImageRequest(t, h, prefix+"/api/custom-field-images", "photo.png", testPNG, login.Token)
	if rec.Code != http.StatusCreated {
		t.Fatalf("subpath upload: %d %s", rec.Code, rec.Body.String())
	}
	var uploaded struct {
		Image struct {
			ID string `json:"id"`
		} `json:"image"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &uploaded)
	if strings.Contains(uploaded.Image.ID, "/") {
		t.Fatalf("returned image id should be opaque, got %q", uploaded.Image.ID)
	}

	req := httptest.NewRequest(http.MethodGet, prefix+"/api/custom-field-images/"+uploaded.Image.ID, nil)
	req.Header.Set("Authorization", "Bearer "+login.Token)
	getRec := httptest.NewRecorder()
	h.ServeHTTP(getRec, req)
	if getRec.Code != http.StatusOK || !bytes.Equal(getRec.Body.Bytes(), testPNG) {
		t.Fatalf("subpath GET image = %d", getRec.Code)
	}
}
