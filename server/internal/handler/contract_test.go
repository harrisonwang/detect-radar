package handler

import (
	"bytes"
	"context"
	"detect-radar/internal/ipintel"
	"detect-radar/internal/journal"
	"detect-radar/internal/reputation"
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"io"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/gofiber/fiber/v2"

	"detect-radar/internal/adapter"
	"detect-radar/internal/config"
	"detect-radar/internal/middleware"
	"detect-radar/internal/model"
	"detect-radar/internal/scan"
	"detect-radar/internal/telemetry"
	"detect-radar/internal/util"
	"time"
)

type contractStubAdapter struct {
	name  string
	tier  string
	intel model.IPIntel
	calls atomic.Int32
}

func (s *contractStubAdapter) Name() string { return s.name }
func (s *contractStubAdapter) Tier() string { return s.tier }
func (s *contractStubAdapter) Lookup(_ context.Context, ip string) (*model.IPIntel, error) {
	s.calls.Add(1)
	cp := s.intel
	if cp.IP == "" {
		cp.IP = ip
	}
	return &cp, nil
}

func TestAPIContract_CurrentConnectionOnlyAndUsageTypeEnum(t *testing.T) {
	local := &contractStubAdapter{
		name: "local",
		tier: "L1",
		intel: model.IPIntel{
			Country:      "US",
			CountryName:  "United States",
			City:         "Los Angeles",
			ASN:          "AS7922",
			Org:          "Comcast Cable",
			UsageType:    model.UsageTypeISP,
			UsageTypeRaw: "residential",
			Source:       "local",
			Tier:         "L1",
		},
	}
	remote := &contractStubAdapter{
		name: "ipapiis",
		tier: "L3",
		intel: model.IPIntel{
			Country:      "US",
			City:         "San Jose",
			ASN:          "AS14061",
			Org:          "DigitalOcean",
			IsHosting:    true,
			UsageType:    model.UsageTypeHosting,
			UsageTypeRaw: "datacenter",
			Source:       "ipapiis",
			Tier:         "L3",
		},
	}

	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote)

	ipSvc := ipintel.NewIPIntelService(reg, nil, nil, nil, nil)
	ipSvc.SetL3DailyLimit(1)

	repSvc := reputation.NewReputationService(config.ReputationConfig{Enabled: false})
	defer repSvc.Close()

	store, err := telemetry.Open(telemetry.Options{Path: filepath.Join(t.TempDir(), "scans.db")})
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	journal := journal.NewJournal(store, nil)

	consistencySvc := scan.NewConsistencyService()
	scanSvc := scan.NewScanService(ipSvc, consistencySvc, repSvc, 34.0522, -118.2437, journal)
	defer scanSvc.Close()

	ipHandler := NewIPIntelHandler(ipSvc)
	scanHandler := NewScanHandler(scanSvc, journal)

	app := fiber.New(fiber.Config{
		EnableTrustedProxyCheck: true,
		TrustedProxies:          []string{"0.0.0.0/0"},
		ProxyHeader:             "X-Real-IP",
		EnableIPValidation:      true,
	})
	api := app.Group("/api/v1")
	api.Get("/ip", ipHandler.GetMyIPIntel)
	api.Get("/ip/text", ipHandler.GetMyIPText)
	api.Get("/card.svg", ipHandler.GetMyIPCardSVG)
	api.Post("/scans", scanHandler.CreateScan)

	const callerIP = "73.162.1.1"
	const targetIP = "1.1.1.1"

	t.Run("GET /api/v1/ip ignores query ip and enforces usage_type + no-store", func(t *testing.T) {
		req := httptest.NewRequest("GET", "/api/v1/ip?ip="+targetIP, nil)
		req.Header.Set("X-Real-IP", callerIP)
		resp, err := app.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()

		if resp.StatusCode != fiber.StatusOK {
			t.Fatalf("status = %d, want 200", resp.StatusCode)
		}
		if cc := resp.Header.Get("Cache-Control"); !strings.Contains(cc, "no-store") {
			t.Errorf("Cache-Control = %q, want no-store", cc)
		}
		var body model.IPIntel
		if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		if body.IP != callerIP {
			t.Fatalf("IP = %q, want caller IP %q (must ignore ?ip=)", body.IP, callerIP)
		}
		if !body.UsageType.IsValidPublic() {
			t.Fatalf("UsageType = %q, want isp/hosting/unknown", body.UsageType)
		}
		if remote.calls.Load() != 0 {
			t.Fatalf("default GET /api/v1/ip must stay on L1+L2, got %d L3 calls", remote.calls.Load())
		}
	})

	t.Run("GET /api/v1/ip?deep=true respects daily L3 quota circuit breaker", func(t *testing.T) {
		req1 := httptest.NewRequest("GET", "/api/v1/ip?deep=true", nil)
		req1.Header.Set("X-Real-IP", "8.8.8.8")
		resp1, err := app.Test(req1)
		if err != nil {
			t.Fatal(err)
		}
		defer resp1.Body.Close()
		var body1 model.IPIntel
		if err := json.NewDecoder(resp1.Body).Decode(&body1); err != nil {
			t.Fatal(err)
		}
		if remote.calls.Load() != 1 {
			t.Fatalf("first ?deep=true should call L3 once, got %d", remote.calls.Load())
		}
		if body1.UsageType != model.UsageTypeHosting || !body1.UsageType.IsValidPublic() {
			t.Fatalf("deep response UsageType = %q, want hosting", body1.UsageType)
		}

		req2 := httptest.NewRequest("GET", "/api/v1/ip?deep=true", nil)
		req2.Header.Set("X-Real-IP", "8.8.4.4")
		resp2, err := app.Test(req2)
		if err != nil {
			t.Fatal(err)
		}
		defer resp2.Body.Close()
		if resp2.StatusCode != fiber.StatusOK {
			t.Fatalf("quota-limited ?deep=true status = %d, want 200 fallback", resp2.StatusCode)
		}
		if remote.calls.Load() != 1 {
			t.Fatalf("L3 daily limit = 1 must block second L3 call, got %d", remote.calls.Load())
		}
	})

	t.Run("GET /api/v1/ip/text and /card.svg ignore query ip", func(t *testing.T) {
		for _, target := range []string{"/api/v1/ip/text?ip=" + targetIP, "/api/v1/card.svg?mask=0&ip=" + targetIP} {
			req := httptest.NewRequest("GET", target, nil)
			req.Header.Set("X-Real-IP", callerIP)
			resp, err := app.Test(req)
			if err != nil {
				t.Fatal(err)
			}
			raw, _ := io.ReadAll(resp.Body)
			resp.Body.Close()
			if strings.Contains(string(raw), targetIP) {
				t.Fatalf("%s resolved query target IP %q:\n%s", target, targetIP, string(raw))
			}
			if !strings.Contains(string(raw), callerIP) {
				t.Fatalf("%s did not resolve caller IP %q:\n%s", target, callerIP, string(raw))
			}
		}
	})

	t.Run("POST /api/v1/scans ignores caller-supplied IP fields", func(t *testing.T) {
		payload := []byte(`{"ip":"1.1.1.1","client_ip":"1.1.1.1","scenario":"strict"}`)
		req := httptest.NewRequest("POST", "/api/v1/scans?ip="+targetIP, bytes.NewReader(payload))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Real-IP", callerIP)
		resp, err := app.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		if resp.StatusCode != fiber.StatusCreated {
			t.Fatalf("status = %d, want 201", resp.StatusCode)
		}
		var rawMap map[string]json.RawMessage
		rawBytes, _ := io.ReadAll(resp.Body)
		if err := json.Unmarshal(rawBytes, &rawMap); err != nil {
			t.Fatal(err)
		}
		if _, hasDiag := rawMap["diagnosis"]; hasDiag {
			t.Fatalf("scan JSON must omit internal diagnosis field, got: %s", string(rawMap["diagnosis"]))
		}
		var body model.ScanResponse
		if err := json.Unmarshal(rawBytes, &body); err != nil {
			t.Fatal(err)
		}
		if body.ServerData.ClientIP != callerIP {
			t.Fatalf("scan client_ip = %q, want caller IP %q", body.ServerData.ClientIP, callerIP)
		}
	})

	t.Run("rate limit returns localized RFC 7807 ProblemDetail", func(t *testing.T) {
		rlApp := fiber.New()
		rlApp.Use(middleware.RateLimit(config.RateLimitConfig{Max: 1, Expiration: time.Minute}))
		rlApp.Get("/t", func(c *fiber.Ctx) error { return c.SendStatus(fiber.StatusOK) })

		r1, err := rlApp.Test(httptest.NewRequest("GET", "/t", nil))
		if err != nil || r1.StatusCode != fiber.StatusOK {
			t.Fatalf("first request status=%d err=%v", r1.StatusCode, err)
		}
		r1.Body.Close()

		r2, err := rlApp.Test(httptest.NewRequest("GET", "/t?lang=en", nil))
		if err != nil {
			t.Fatal(err)
		}
		defer r2.Body.Close()
		if r2.StatusCode != fiber.StatusTooManyRequests {
			t.Fatalf("rate-limited status = %d, want 429", r2.StatusCode)
		}
		var prob util.ProblemDetail
		if err := json.NewDecoder(r2.Body).Decode(&prob); err != nil {
			t.Fatal(err)
		}
		if prob.Type != util.ProblemTypeRateLimitExceeded || prob.Status != fiber.StatusTooManyRequests || prob.Title != "Too Many Requests" {
			t.Fatalf("unexpected ProblemDetail: %+v", prob)
		}
	})

	t.Run("no path-parameter arbitrary IP lookup route", func(t *testing.T) {
		req := httptest.NewRequest("GET", "/api/v1/ip/"+targetIP, nil)
		req.Header.Set("X-Real-IP", callerIP)
		resp, err := app.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != fiber.StatusNotFound {
			t.Fatalf("GET /api/v1/ip/:ip status = %d, want 404", resp.StatusCode)
		}
	})
}

func TestMainRoutes_NoArbitraryIPLookupRoute(t *testing.T) {
	mainPath := filepath.Join("..", "..", "cmd", "server", "main.go")
	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, mainPath, nil, 0)
	if err != nil {
		t.Fatalf("parse %s: %v", mainPath, err)
	}

	ast.Inspect(file, func(n ast.Node) bool {
		call, ok := n.(*ast.CallExpr)
		if !ok || len(call.Args) == 0 {
			return true
		}
		sel, ok := call.Fun.(*ast.SelectorExpr)
		if !ok {
			return true
		}
		switch sel.Sel.Name {
		case "Get", "Post", "Put", "Delete", "All":
		default:
			return true
		}
		lit, ok := call.Args[0].(*ast.BasicLit)
		if !ok || lit.Kind != token.STRING {
			return true
		}
		route := strings.Trim(lit.Value, `"`)
		if strings.Contains(route, "/ip/:") || strings.Contains(route, "/reputation/:") {
			t.Errorf("disallowed arbitrary third-party IP route registered in main.go: %s", route)
		}
		return true
	})
}
