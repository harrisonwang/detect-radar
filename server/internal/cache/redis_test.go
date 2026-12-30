package cache

import "testing"

func TestRedisCache_VersionedNamespaceKeys(t *testing.T) {
	c := &RedisCache{}
	if got := c.basicKey("1.2.3.4"); got != "ipintel:v3:basic:1.2.3.4" {
		t.Fatalf("unscoped basicKey = %q", got)
	}
	if got := c.deepKey("1.2.3.4"); got != "ipintel:v3:deep:1.2.3.4" {
		t.Fatalf("unscoped deepKey = %q", got)
	}

	c.SetNamespace("s5-abcdef123456")
	if got := c.basicKey("1.2.3.4"); got != "ipintel:v3:s5-abcdef123456:basic:1.2.3.4" {
		t.Fatalf("scoped basicKey = %q", got)
	}
	if got := c.deepKey("1.2.3.4"); got != "ipintel:v3:s5-abcdef123456:deep:1.2.3.4" {
		t.Fatalf("scoped deepKey = %q", got)
	}

	c.SetNamespace("s5-999999999999")
	if got := c.basicKey("1.2.3.4"); got != "ipintel:v3:s5-999999999999:basic:1.2.3.4" {
		t.Fatalf("switched basicKey = %q", got)
	}
}
