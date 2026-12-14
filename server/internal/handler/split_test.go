package handler

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"detect-radar/internal/adapter"
	"detect-radar/internal/model"
	"detect-radar/internal/service"

	"github.com/gofiber/fiber/v2"
)

func TestSplitHandler_LookupExits(t *testing.T) {
	reg := adapter.NewRegistry()
	reg.SetLocal(&mapIntelAdapter{
		byIP: map[string]*model.IPIntel{
			"222.247.54.19": {
				IP:          "222.247.54.19",
				Country:     "CN",
				CountryName: "中国",
				City:        "长沙",
				ASN:         "4134",
				ISP:         "中国电信",
				GeoZH:       &model.LocalizedGeo{CountryName: "中国", City: "长沙", ISP: "中国电信"},
				GeoEN:       &model.LocalizedGeo{CountryName: "China", City: "Changsha", ISP: "China Telecom"},
			},
		},
	})
	svc := service.NewIPIntelService(reg, nil, nil, nil, nil)
	h := NewSplitHandler(svc)

	app := fiber.New()
	app.Post("/api/v1/split/exits", h.LookupExits)

	req := httptest.NewRequest(http.MethodPost, "/api/v1/split/exits?lang=zh", bytes.NewBufferString(`{"ips":["222.247.54.19","10.0.0.1"]}`))
	req.Header.Set("Content-Type", "application/json")
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("app.Test failed: %v", err)
	}
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", resp.StatusCode)
	}
	if cc := resp.Header.Get("Cache-Control"); cc == "" {
		t.Fatal("expected Cache-Control no-store header")
	}
	var out service.SplitExitLookupResponse
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		t.Fatalf("decode failed: %v", err)
	}
	if len(out.Exits) != 1 || out.Exits["222.247.54.19"].City != "长沙" {
		t.Fatalf("unexpected exits: %+v", out.Exits)
	}

	tooMany := httptest.NewRequest(http.MethodPost, "/api/v1/split/exits", bytes.NewBufferString(`{"ips":["1.1.1.1","1.1.1.2","1.1.1.3","1.1.1.4","1.1.1.5","1.1.1.6","1.1.1.7","1.1.1.8","1.1.1.9"]}`))
	tooMany.Header.Set("Content-Type", "application/json")
	resp2, err := app.Test(tooMany)
	if err != nil {
		t.Fatalf("app.Test tooMany failed: %v", err)
	}
	if resp2.StatusCode != http.StatusBadRequest {
		t.Fatalf("tooMany status = %d, want 400", resp2.StatusCode)
	}
}
