package middleware

import (
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v2"
)

func TestSameSiteOnly(t *testing.T) {
	app := fiber.New()
	app.Get("/api/v1/ip/lookup", SameSiteOnly([]string{"https://detectradar.com", "https://www.detectradar.com"}), func(c *fiber.Ctx) error {
		return c.SendStatus(fiber.StatusOK)
	})

	cases := []struct {
		name    string
		host    string
		headers map[string]string
		want    int
	}{
		{
			name: "direct curl without origin/referer/sec-fetch blocked",
			host: "detectradar.com",
			want: fiber.StatusForbidden,
		},
		{
			name: "direct browser navigation blocked",
			host: "detectradar.com",
			headers: map[string]string{
				"Sec-Fetch-Site": "none",
				"Sec-Fetch-Mode": "navigate",
			},
			want: fiber.StatusForbidden,
		},
		{
			name: "cross-site fetch blocked",
			host: "detectradar.com",
			headers: map[string]string{
				"Origin":         "https://evil.example",
				"Sec-Fetch-Site": "cross-site",
				"Sec-Fetch-Mode": "cors",
			},
			want: fiber.StatusForbidden,
		},
		{
			name: "same-origin browser fetch with referer allowed",
			host: "detectradar.com",
			headers: map[string]string{
				"Referer":        "https://detectradar.com/ip/?q=1.1.1.1",
				"Sec-Fetch-Site": "same-origin",
				"Sec-Fetch-Mode": "cors",
			},
			want: fiber.StatusOK,
		},
		{
			name: "same-site dual-stack fetch from main domain to 4.detectradar.com allowed",
			host: "4.detectradar.com",
			headers: map[string]string{
				"Origin":         "https://detectradar.com",
				"Sec-Fetch-Site": "same-site",
				"Sec-Fetch-Mode": "cors",
			},
			want: fiber.StatusOK,
		},
		{
			name: "privacy stripped referer on same-origin fetch allowed",
			host: "detectradar.com",
			headers: map[string]string{
				"Sec-Fetch-Site": "same-origin",
				"Sec-Fetch-Mode": "cors",
			},
			want: fiber.StatusOK,
		},
		{
			name: "local dev proxy from localhost:4321 to 127.0.0.1:8080 allowed",
			host: "127.0.0.1:8080",
			headers: map[string]string{
				"Referer":          "http://localhost:4321/ip/",
				"X-Forwarded-Host": "localhost:4321",
				"Sec-Fetch-Site":   "same-origin",
				"Sec-Fetch-Mode":   "cors",
			},
			want: fiber.StatusOK,
		},
		{
			name: "spoofed localhost origin against production host blocked",
			host: "detectradar.com",
			headers: map[string]string{
				"Origin": "http://localhost:4321",
			},
			want: fiber.StatusForbidden,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest("GET", "/api/v1/ip/lookup?ip=1.1.1.1", nil)
			req.Host = tc.host
			for k, v := range tc.headers {
				req.Header.Set(k, v)
			}
			resp, err := app.Test(req)
			if err != nil {
				t.Fatal(err)
			}
			resp.Body.Close()
			if resp.StatusCode != tc.want {
				t.Fatalf("status = %d, want %d", resp.StatusCode, tc.want)
			}
		})
	}
}
