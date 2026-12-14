package util

import (
	"io"
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v2"
)

func TestResolveLang_ExplicitQueryOnly(t *testing.T) {
	app := fiber.New()
	app.Get("/t", func(c *fiber.Ctx) error {
		return c.SendString(ResolveLang(c))
	})

	cases := []struct {
		name           string
		url            string
		acceptLanguage string
		want           string
	}{
		{"default_zh", "/t", "", LangZH},
		{"ignores_accept_language_en", "/t", "en-US,en;q=0.9", LangZH},
		{"explicit_en", "/t?lang=en", "", LangEN},
		{"explicit_en_us", "/t?lang=en-US", "zh-CN,zh;q=0.9", LangEN},
		{"explicit_zh", "/t?lang=zh-CN", "en-US,en;q=0.9", LangZH},
		{"explicit_de", "/t?lang=de", "", "de"},
		{"explicit_de_de", "/t?lang=de-DE", "zh-CN,zh;q=0.9", "de"},
		{"explicit_ja", "/t?lang=ja", "", "ja"},
		{"unknown_query_falls_back_zh", "/t?lang=fr", "en-US,en;q=0.9", LangZH},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest("GET", tc.url, nil)
			if tc.acceptLanguage != "" {
				req.Header.Set("Accept-Language", tc.acceptLanguage)
			}
			resp, err := app.Test(req)
			if err != nil {
				t.Fatalf("app.Test: %v", err)
			}
			defer resp.Body.Close()
			body, _ := io.ReadAll(resp.Body)
			if string(body) != tc.want {
				t.Fatalf("got %q, want %q", string(body), tc.want)
			}
		})
	}
}
