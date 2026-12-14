package i18n

import (
	"reflect"
	"regexp"
	"sort"
	"testing"
	"testing/fstest"
)

var placeholderRE = regexp.MustCompile(`\{([a-zA-Z0-9_]+)\}`)

func extractPlaceholders(s string) []string {
	matches := placeholderRE.FindAllStringSubmatch(s, -1)
	if len(matches) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(matches))
	out := make([]string, 0, len(matches))
	for _, m := range matches {
		if _, ok := seen[m[1]]; ok {
			continue
		}
		seen[m[1]] = struct{}{}
		out = append(out, m[1])
	}
	sort.Strings(out)
	return out
}

func TestLocaleBundles_KeyAndPlaceholderParity(t *testing.T) {
	tags := Locales()
	if len(tags) < 2 {
		t.Fatalf("expected at least 2 locales, got %v", tags)
	}
	base := bundles[DefaultLang]
	if len(base) == 0 {
		t.Fatalf("default locale %q bundle is empty", DefaultLang)
	}
	for _, tag := range tags {
		msgs := bundles[tag]
		for k, baseVal := range base {
			val, ok := msgs[k]
			if !ok {
				t.Errorf("locale %q missing key %q", tag, k)
				continue
			}
			if val == "" {
				t.Errorf("locale %q has empty value for key %q", tag, k)
			}
			wantPH := extractPlaceholders(baseVal)
			gotPH := extractPlaceholders(val)
			if !reflect.DeepEqual(wantPH, gotPH) {
				t.Errorf("locale %q key %q placeholders = %v, want %v", tag, k, gotPH, wantPH)
			}
		}
		for k := range msgs {
			if _, ok := base[k]; !ok {
				t.Errorf("locale %q has extra key %q not in %q", tag, k, DefaultLang)
			}
		}
	}
}

func TestNormalizeMatchAndFallback(t *testing.T) {
	if got := Normalize("en-US"); got != "en" {
		t.Fatalf("Normalize(en-US) = %q, want en", got)
	}
	if got := Normalize("zh_CN"); got != "zh" {
		t.Fatalf("Normalize(zh_CN) = %q, want zh", got)
	}
	if got := Normalize("fr-FR"); got != "" {
		t.Fatalf("Normalize(fr-FR) = %q, want empty", got)
	}
	if got := Match("fr-FR"); got != DefaultLang {
		t.Fatalf("Match(fr-FR) = %q, want %q", got, DefaultLang)
	}
	if got := T("en", "err.scan_not_found", "id", "abc"); got != "Scan 'abc' not found or expired" {
		t.Fatalf("T(en, scan_not_found) = %q", got)
	}
	if got := T("zh", "err.scan_not_found", "id", "abc"); got != "扫描 'abc' 不存在或已过期" {
		t.Fatalf("T(zh, scan_not_found) = %q", got)
	}
	if got := T("en", "nonexistent.key"); got != "nonexistent.key" {
		t.Fatalf("T(unknown key) = %q, want key itself", got)
	}
}

func TestDynamicAdditionalLocaleBundle(t *testing.T) {
	memFS := fstest.MapFS{
		"locales/zh.json": {Data: []byte(`{"greeting":"你好 {name}","only_zh":"中文"}`)},
		"locales/en.json": {Data: []byte(`{"greeting":"Hello {name}","only_en":"English"}`)},
		"locales/ja.json": {Data: []byte(`{"greeting":"こんにちは {name}"}`)},
	}
	loaded, tags, err := loadBundles(memFS, "locales")
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(tags, []string{"en", "ja", "zh"}) {
		t.Fatalf("tags = %v, want [en ja zh]", tags)
	}
	origBundles, origSupported := bundles, supported
	bundles, supported = loaded, tags
	t.Cleanup(func() { bundles, supported = origBundles, origSupported })

	if got := Normalize("ja-JP"); got != "ja" {
		t.Fatalf("Normalize(ja-JP) = %q, want ja", got)
	}
	if IsChinese("ja") {
		t.Fatalf("IsChinese(ja) must be false")
	}
	if got := T("ja-JP", "greeting", "name", "Alice"); got != "こんにちは Alice" {
		t.Fatalf("T(ja-JP, greeting) = %q", got)
	}
	if got := T("ja", "only_en"); got != "English" {
		t.Fatalf("missing key in ja should fall back to en, got %q", got)
	}
	if got := T("ja", "only_zh"); got != "中文" {
		t.Fatalf("missing key in ja+en should fall back to zh, got %q", got)
	}
}
