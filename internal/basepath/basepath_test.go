package basepath

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestNormalizeAccepts(t *testing.T) {
	cases := map[string]string{
		"":                           "/",
		"/":                          "/",
		"/itemized":                  "/itemized",
		"/itemized/":                 "/itemized",
		"/api/hassio_ingress/token":  "/api/hassio_ingress/token",
		"/api/hassio_ingress/token/": "/api/hassio_ingress/token",
		"/a-b_c.d~e":                 "/a-b_c.d~e",
	}
	for raw, want := range cases {
		got, err := Normalize(raw)
		if err != nil {
			t.Errorf("Normalize(%q) unexpected error: %v", raw, err)
			continue
		}
		if got != want {
			t.Errorf("Normalize(%q) = %q, want %q", raw, got, want)
		}
	}
}

func TestNormalizeRejects(t *testing.T) {
	cases := []string{
		"itemized",
		"//itemized",
		`/\itemized`,
		"/itemized//nested",
		"/itemized\\nested",
		"/itemized\n",
		"/itemized\r\n",
		"/itemized?x=1",
		"/itemized#frag",
		"/.",
		"/..",
		"/itemized/../secret",
		"/itemized/./nested",
		"/%2e%2e/secret",
		"/itemized%2Fsecret",
		"/itemized%5csecret",
		"http://example.com/itemized",
	}
	for _, raw := range cases {
		if got, err := Normalize(raw); err == nil {
			t.Errorf("Normalize(%q) = %q, want error", raw, got)
		}
	}
}

func TestContextAccessors(t *testing.T) {
	ctx := context.Background()
	if got := BasePathFromContext(ctx); got != "/" {
		t.Fatalf("default base = %q, want /", got)
	}
	if got := CookiePath(ctx); got != "/" {
		t.Fatalf("default cookie path = %q, want /", got)
	}

	for _, base := range []string{"/", "/itemized", "/api/hassio_ingress/token"} {
		ctx := WithBasePath(context.Background(), base)
		for i := 0; i < 3; i++ {
			if got := BasePathFromContext(ctx); got != base {
				t.Fatalf("base iteration %d = %q, want %q", i, got, base)
			}
			if got := CookiePath(ctx); got != base {
				t.Fatalf("cookie path iteration %d = %q, want %q", i, got, base)
			}
		}
	}
}

func TestJoin(t *testing.T) {
	cases := []struct {
		base, path, want string
	}{
		{"/", "/api/products", "/api/products"},
		{"/", "", "/"},
		{"/", "//evil.com", "/evil.com"},
		{"/", `/\evil.com`, "/evil.com"},
		{"/itemized", "/api/products", "/itemized/api/products"},
		{"/itemized", "//evil.com", "/itemized/evil.com"},
		{"/itemized", "/", "/itemized/"},
		{"/itemized", "", "/itemized/"},
		{"/itemized", "/?status=due_soon", "/itemized/?status=due_soon"},
		{"/api/hassio_ingress/token", "/go/i/42", "/api/hassio_ingress/token/go/i/42"},
	}
	for _, tc := range cases {
		if got := Join(tc.base, tc.path); got != tc.want {
			t.Errorf("Join(%q, %q) = %q, want %q", tc.base, tc.path, got, tc.want)
		}
	}
}

func TestMiddlewarePrecedence(t *testing.T) {
	var gotBase, gotPath string
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotBase = BasePathFromContext(r.Context())
		gotPath = r.URL.Path
	})

	t.Run("root default", func(t *testing.T) {
		req := httptest.NewRequest("GET", "/up", nil)
		Middleware(next, "/", false).ServeHTTP(httptest.NewRecorder(), req)
		if gotBase != "/" || gotPath != "/up" {
			t.Fatalf("base=%q path=%q", gotBase, gotPath)
		}
	})

	t.Run("static base", func(t *testing.T) {
		req := httptest.NewRequest("GET", "/api/products", nil)
		Middleware(next, "/itemized", false).ServeHTTP(httptest.NewRecorder(), req)
		if gotBase != "/itemized" || gotPath != "/api/products" {
			t.Fatalf("base=%q path=%q", gotBase, gotPath)
		}
	})

	t.Run("trusted header wins", func(t *testing.T) {
		req := httptest.NewRequest("GET", "/api/products", nil)
		req.Header.Set("X-Ingress-Path", "/api/hassio_ingress/abc")
		Middleware(next, "/itemized", true).ServeHTTP(httptest.NewRecorder(), req)
		if gotBase != "/api/hassio_ingress/abc" {
			t.Fatalf("base=%q", gotBase)
		}
	})

	t.Run("untrusted header ignored", func(t *testing.T) {
		req := httptest.NewRequest("GET", "/api/products", nil)
		req.Header.Set("X-Ingress-Path", "/evil")
		Middleware(next, "/itemized", false).ServeHTTP(httptest.NewRecorder(), req)
		if gotBase != "/itemized" {
			t.Fatalf("base=%q", gotBase)
		}
	})

	t.Run("malformed trusted header rejected", func(t *testing.T) {
		req := httptest.NewRequest("GET", "/api/products", nil)
		req.Header.Set("X-Ingress-Path", "//evil")
		rec := httptest.NewRecorder()
		Middleware(next, "/", true).ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("status=%d, want 400", rec.Code)
		}
	})
}

func TestMiddlewareStripsPreservedPrefix(t *testing.T) {
	var gotPath string
	next2 := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
	})

	cases := []struct {
		name, target, base, wantPath string
	}{
		{"preserved", "/itemized/api/products", "/itemized", "/api/products"},
		{"already stripped", "/api/products", "/itemized", "/api/products"},
		{"segment boundary", "/itemizedevil/api/products", "/itemized", "/itemizedevil/api/products"},
		{"prefixed up", "/itemized/up", "/itemized", "/up"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest("GET", tc.target, nil)
			Middleware(next2, tc.base, false).ServeHTTP(httptest.NewRecorder(), req)
			if gotPath != tc.wantPath {
				t.Fatalf("path=%q, want %q", gotPath, tc.wantPath)
			}
		})
	}
}

func TestMiddlewareRedirectsExactBase(t *testing.T) {
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Fatalf("unexpected downstream call for %s", r.URL.Path)
	})
	req := httptest.NewRequest("GET", "/itemized?status=due_soon", nil)
	rec := httptest.NewRecorder()
	Middleware(next, "/itemized", false).ServeHTTP(rec, req)
	if rec.Code != http.StatusFound {
		t.Fatalf("status=%d, want 302", rec.Code)
	}
	if loc := rec.Header().Get("Location"); loc != "/itemized/?status=due_soon" {
		t.Fatalf("location=%q", loc)
	}
}

func TestMiddlewareRawPath(t *testing.T) {
	var gotPath, gotRawPath string
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotRawPath = r.URL.RawPath
	})

	t.Run("empty raw", func(t *testing.T) {
		req := httptest.NewRequest("GET", "/itemized/api/products", nil)
		Middleware(next, "/itemized", false).ServeHTTP(httptest.NewRecorder(), req)
		if gotPath != "/api/products" || gotRawPath != "" {
			t.Fatalf("path=%q raw=%q", gotPath, gotRawPath)
		}
	})

	t.Run("matching raw kept", func(t *testing.T) {
		req := httptest.NewRequest("GET", "/itemized/api/a%20b", nil)
		req.URL.RawPath = "/itemized/api/a%20b"
		Middleware(next, "/itemized", false).ServeHTTP(httptest.NewRecorder(), req)
		if gotPath != "/api/a b" || gotRawPath != "/api/a%20b" {
			t.Fatalf("path=%q raw=%q, want path=%q raw=%q", gotPath, gotRawPath, "/api/a b", "/api/a%20b")
		}
	})

	t.Run("inconsistent raw cleared", func(t *testing.T) {
		req := httptest.NewRequest("GET", "/itemized/api/a%20b", nil)
		req.URL.RawPath = "/itemized/api/other%20b"
		Middleware(next, "/itemized", false).ServeHTTP(httptest.NewRecorder(), req)
		if gotPath != "/api/a b" || gotRawPath != "" {
			t.Fatalf("path=%q raw=%q, want path=%q raw=%q", gotPath, gotRawPath, "/api/a b", "")
		}
	})
}

func TestMiddlewarePreservesQuery(t *testing.T) {
	var gotQuery string
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotQuery = r.URL.RawQuery
	})
	req := httptest.NewRequest("GET", "/itemized/api/products?status=all&q=milk", nil)
	Middleware(next, "/itemized", false).ServeHTTP(httptest.NewRecorder(), req)
	if gotQuery != "status=all&q=milk" {
		t.Fatalf("query=%q", gotQuery)
	}
}

func TestMiddlewareEmptyStrippedPathBecomesRoot(t *testing.T) {
	var gotPath string
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
	})
	req := httptest.NewRequest("GET", "/itemized/", nil)
	Middleware(next, "/itemized", false).ServeHTTP(httptest.NewRecorder(), req)
	if gotPath != "/" {
		t.Fatalf("path=%q, want /", gotPath)
	}
}
