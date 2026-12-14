package middleware

import (
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/limiter"

	"detect-radar/internal/config"
	"detect-radar/internal/i18n"
	"detect-radar/internal/util"
)

func RateLimit(cfg config.RateLimitConfig) fiber.Handler {
	return newLimiter(cfg.Max, cfg.Expiration, func(c *fiber.Ctx) bool {
		return c.Path() == "/api/v1/ping"
	})
}

func newLimiter(max int, expiration time.Duration, skip func(*fiber.Ctx) bool) fiber.Handler {
	return limiter.New(limiter.Config{
		Max:        max,
		Expiration: expiration,
		Next:       skip,
		KeyGenerator: func(c *fiber.Ctx) string {
			return c.IP()
		},
		LimitReached: func(c *fiber.Ctx) error {
			return util.RateLimitExceeded(c, i18n.TC(c, "err.rate_limit"))
		},
	})
}
