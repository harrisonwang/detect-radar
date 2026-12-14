package util

import (
	"detect-radar/internal/i18n"

	"github.com/gofiber/fiber/v2"
)

const (
	LangZH = i18n.DefaultLang
	LangEN = i18n.FallbackLang
)

func NormalizeLang(raw string) string {
	return i18n.Normalize(raw)
}

func ResolveLang(c *fiber.Ctx) string {
	return i18n.Resolve(c)
}
