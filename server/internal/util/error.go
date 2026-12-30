package util

import (
	"detect-radar/internal/i18n"

	"github.com/gofiber/fiber/v2"
)

type ProblemDetail struct {
	Type     string `json:"type"`
	Title    string `json:"title"`
	Status   int    `json:"status"`
	Detail   string `json:"detail,omitempty"`
	Instance string `json:"instance,omitempty"`
}

const (
	ProblemTypeInvalidParameter   = "https://detectradar.com/problems/invalid-parameter"
	ProblemTypeMissingParameter   = "https://detectradar.com/problems/missing-parameter"
	ProblemTypeResourceNotFound   = "https://detectradar.com/problems/resource-not-found"
	ProblemTypeInternalError      = "https://detectradar.com/problems/internal-error"
	ProblemTypeServiceUnavailable = "https://detectradar.com/problems/service-unavailable"
	ProblemTypeRateLimitExceeded  = "https://detectradar.com/problems/rate-limit-exceeded"
	ProblemTypeForbidden          = "https://detectradar.com/problems/forbidden"
)

func Error(c *fiber.Ctx, status int, title, detail string) error {
	return c.Status(status).JSON(ProblemDetail{
		Type:     "about:blank",
		Title:    title,
		Status:   status,
		Detail:   detail,
		Instance: c.Path(),
	})
}

func RFC7807Error(c *fiber.Ctx, problemType, title string, status int, detail string) error {
	return c.Status(status).JSON(ProblemDetail{
		Type:     problemType,
		Title:    title,
		Status:   status,
		Detail:   detail,
		Instance: c.Path(),
	})
}

func InvalidParameter(c *fiber.Ctx, detail string) error {
	return RFC7807Error(c, ProblemTypeInvalidParameter, i18n.TC(c, "err.title.invalid_param"), fiber.StatusBadRequest, detail)
}

func MissingParameter(c *fiber.Ctx, detail string) error {
	return RFC7807Error(c, ProblemTypeMissingParameter, i18n.TC(c, "err.title.missing_param"), fiber.StatusBadRequest, detail)
}

func ResourceNotFound(c *fiber.Ctx, detail string) error {
	return RFC7807Error(c, ProblemTypeResourceNotFound, i18n.TC(c, "err.title.not_found"), fiber.StatusNotFound, detail)
}

func InternalError(c *fiber.Ctx, detail string) error {
	return RFC7807Error(c, ProblemTypeInternalError, i18n.TC(c, "err.title.internal"), fiber.StatusInternalServerError, detail)
}

func RateLimitExceeded(c *fiber.Ctx, detail string) error {
	return RFC7807Error(c, ProblemTypeRateLimitExceeded, i18n.TC(c, "err.title.rate_limit"), fiber.StatusTooManyRequests, detail)
}

func Forbidden(c *fiber.Ctx, detail string) error {
	return RFC7807Error(c, ProblemTypeForbidden, i18n.TC(c, "err.title.forbidden"), fiber.StatusForbidden, detail)
}
