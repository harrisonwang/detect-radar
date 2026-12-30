package i18n

import (
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"path"
	"sort"
	"strings"

	"github.com/gofiber/fiber/v2"
)

const (
	DefaultLang  = "zh"
	FallbackLang = "en"
)

//go:embed locales/*.json
var localeFS embed.FS

var (
	bundles   map[string]map[string]string
	supported []string
)

func init() {
	loaded, tags, err := loadBundles(localeFS, "locales")
	if err != nil {
		panic(err)
	}
	bundles = loaded
	supported = tags
}

func loadBundles(fsys fs.FS, dir string) (map[string]map[string]string, []string, error) {
	entries, err := fs.ReadDir(fsys, dir)
	if err != nil {
		return nil, nil, err
	}
	out := make(map[string]map[string]string, len(entries))
	tags := make([]string, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		tag := strings.ToLower(strings.TrimSuffix(entry.Name(), ".json"))
		raw, err := fs.ReadFile(fsys, path.Join(dir, entry.Name()))
		if err != nil {
			return nil, nil, err
		}
		msgs := make(map[string]string)
		if err := json.Unmarshal(raw, &msgs); err != nil {
			return nil, nil, fmt.Errorf("i18n %s: %w", entry.Name(), err)
		}
		out[tag] = msgs
		tags = append(tags, tag)
	}
	sort.Strings(tags)
	return out, tags, nil
}

func Locales() []string {
	out := make([]string, len(supported))
	copy(out, supported)
	return out
}

func Normalize(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	if s == "" {
		return ""
	}
	s = strings.ReplaceAll(s, "_", "-")
	if _, ok := bundles[s]; ok {
		return s
	}
	if idx := strings.IndexByte(s, '-'); idx > 0 {
		base := s[:idx]
		if _, ok := bundles[base]; ok {
			return base
		}
	}
	return ""
}

func Match(raw string) string {
	if tag := Normalize(raw); tag != "" {
		return tag
	}
	return DefaultLang
}

func Resolve(c *fiber.Ctx) string {
	if c == nil {
		return DefaultLang
	}
	return Match(c.Query("lang"))
}

func IsChinese(lang string) bool {
	tag := Match(lang)
	return tag == "zh" || strings.HasPrefix(tag, "zh-")
}

func Has(lang, key string) bool {
	tag := Match(lang)
	if msgs, ok := bundles[tag]; ok {
		_, found := msgs[key]
		return found
	}
	return false
}

func lookup(lang, key string) string {
	tag := Match(lang)
	if msgs, ok := bundles[tag]; ok {
		if val, found := msgs[key]; found {
			return val
		}
	}
	if tag != FallbackLang {
		if msgs, ok := bundles[FallbackLang]; ok {
			if val, found := msgs[key]; found {
				return val
			}
		}
	}
	if tag != DefaultLang {
		if msgs, ok := bundles[DefaultLang]; ok {
			if val, found := msgs[key]; found {
				return val
			}
		}
	}
	return key
}

func T(lang, key string, kv ...any) string {
	val := lookup(lang, key)
	if len(kv) < 2 {
		return val
	}
	pairs := make([]string, 0, len(kv))
	for i := 0; i+1 < len(kv); i += 2 {
		k, ok := kv[i].(string)
		if !ok || k == "" {
			continue
		}
		pairs = append(pairs, "{"+k+"}", fmt.Sprint(kv[i+1]))
	}
	if len(pairs) == 0 {
		return val
	}
	return strings.NewReplacer(pairs...).Replace(val)
}

func TC(c *fiber.Ctx, key string, kv ...any) string {
	return T(Resolve(c), key, kv...)
}

func ScriptLang(lang string) string {
	if IsChinese(lang) {
		return "zh"
	}
	return "en"
}
