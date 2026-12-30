package middleware

import (
	"net/url"
	"strings"

	"github.com/gofiber/fiber/v2"

	"detect-radar/internal/i18n"
	"detect-radar/internal/util"
)

// SameSiteOnly restricts an internal web-app endpoint to requests originating
// from DetectRadar's own pages (including configured CORS origins and local
// loopback dev proxies), rejecting direct curl / third-party scraping calls.
func SameSiteOnly(allowOrigins []string) fiber.Handler {
	allowed := make(map[string]struct{}, len(allowOrigins))
	for _, raw := range allowOrigins {
		if norm := normalizeOrigin(raw); norm != "" {
			allowed[norm] = struct{}{}
		}
	}

	return func(c *fiber.Ctx) error {
		fetchSite := strings.ToLower(strings.TrimSpace(c.Get("Sec-Fetch-Site")))
		fetchMode := strings.ToLower(strings.TrimSpace(c.Get("Sec-Fetch-Mode")))
		if fetchSite == "cross-site" || fetchSite == "none" || fetchMode == "navigate" {
			return util.Forbidden(c, i18n.TC(c, "err.same_site_only"))
		}

		reqOrigin := normalizeOrigin(c.Get("Origin"))
		if reqOrigin == "" {
			reqOrigin = normalizeOrigin(c.Get("Referer"))
		}

		if reqOrigin == "" {
			if fetchSite == "same-origin" {
				return c.Next()
			}
			return util.Forbidden(c, i18n.TC(c, "err.same_site_only"))
		}

		if _, ok := allowed[reqOrigin]; ok {
			return c.Next()
		}
		if isSameRequestHost(c, reqOrigin) {
			return c.Next()
		}
		return util.Forbidden(c, i18n.TC(c, "err.same_site_only"))
	}
}

func normalizeOrigin(raw string) string {
	v := strings.TrimSpace(raw)
	if v == "" {
		return ""
	}
	u, err := url.Parse(v)
	if err != nil || u.Host == "" {
		return ""
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return ""
	}
	return scheme + "://" + strings.ToLower(u.Host)
}

func isSameRequestHost(c *fiber.Ctx, origin string) bool {
	u, err := url.Parse(origin)
	if err != nil || u.Host == "" {
		return false
	}
	originHost := strings.ToLower(u.Host)
	for _, candidate := range []string{c.Get("X-Forwarded-Host"), c.Hostname(), string(c.Request().Host())} {
		host := strings.ToLower(strings.TrimSpace(strings.Split(candidate, ",")[0]))
		if host != "" && host == originHost {
			return true
		}
	}
	return isLoopbackHost(originHost) && (isLoopbackHost(c.Hostname()) || isLoopbackHost(string(c.Request().Host())))
}

func isLoopbackHost(host string) bool {
	h := strings.ToLower(strings.TrimSpace(host))
	if h == "" {
		return false
	}
	if strings.HasPrefix(h, "[::1]") {
		return true
	}
	if idx := strings.LastIndex(h, ":"); idx > 0 && !strings.Contains(h, "]") {
		h = h[:idx]
	}
	return h == "localhost" || h == "127.0.0.1"
}
