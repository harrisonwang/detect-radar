package config

import (
	"strings"
	"testing"
	"time"

	"github.com/spf13/viper"
)

// 配置文件用下划线命名，而 mapstructure 默认按「字段名去大小写」匹配（read_timeout ≠ readtimeout）。
// 缺 tag 时整项被静默忽略、只剩默认值生效——改配置没反应，且没有任何报错。
// 这里对所有下划线键做一次端到端断言：写进 YAML 的值必须真的落到结构体上。
func TestSnakeCaseKeysActuallyBind(t *testing.T) {
	const yaml = `
server:
  read_timeout: 7s
  write_timeout: 8s
  trusted_proxies: ["10.0.0.1"]
  proxy_header: "X-Forwarded-For"
cors:
  allow_origins: ["https://example.test"]
  allow_methods: ["GET"]
  allow_headers: ["X-Custom"]
  allow_credentials: true
rate_limit:
  max: 7
  expiration: 5s
dns:
  dnstap_addr: ":7000"
stun:
  addr: ":13478"
reputation:
  dnsbl_zones: ["bl.spamcop.net", "dnsbl.dronebl.org"]
  dnsbl_resolver: "127.0.0.1:5353"
rtt:
  server_lat: 51.5074
  server_lon: -0.1278
geodb:
  service_name: "detectradar"
  reload_mode: "restart"
  ipinfo_enabled: false
  ipinfo_token: "tok_ipinfo"
  ipinfo_lite_url: "https://example.test/ipinfo.mmdb"
  ipinfo_min_bytes: 12345
  global_geo_enabled: false
  global_geo_min_bytes: 6789
  global_geo_extra_geofeeds: ["vultr=https://example.test/geofeed.csv"]
  ip2location_download_token: "tok_ip2loc"
`
	viper.Reset()
	defer viper.Reset()
	setDefaults()
	viper.SetConfigType("yaml")
	if err := viper.ReadConfig(strings.NewReader(yaml)); err != nil {
		t.Fatal(err)
	}
	var cfg Config
	if err := viper.Unmarshal(&cfg); err != nil {
		t.Fatal(err)
	}

	checks := []struct {
		key       string
		got, want any
	}{
		{"server.read_timeout", cfg.Server.ReadTimeout, 7 * time.Second},
		{"server.write_timeout", cfg.Server.WriteTimeout, 8 * time.Second},
		{"server.proxy_header", cfg.Server.ProxyHeader, "X-Forwarded-For"},
		{"cors.allow_credentials", cfg.CORS.AllowCredentials, true},
		{"rate_limit.max", cfg.RateLimit.Max, 7},
		{"rate_limit.expiration", cfg.RateLimit.Expiration, 5 * time.Second},
		{"dns.dnstap_addr", cfg.DNS.DNSTapAddr, ":7000"},
		{"stun.addr", cfg.STUN.Addr, ":13478"},
		{"reputation.dnsbl_resolver", cfg.Reputation.DNSBLResolver, "127.0.0.1:5353"},
		{"rtt.server_lat", cfg.RTT.ServerLat, 51.5074},
		{"rtt.server_lon", cfg.RTT.ServerLon, -0.1278},
		{"geodb.service_name", cfg.GeoDB.ServiceName, "detectradar"},
		{"geodb.reload_mode", cfg.GeoDB.ReloadMode, "restart"},
		{"geodb.ipinfo_enabled", cfg.GeoDB.IPInfoEnabled, false},
		{"geodb.ipinfo_token", cfg.GeoDB.IPInfoToken, "tok_ipinfo"},
		{"geodb.ipinfo_lite_url", cfg.GeoDB.IPInfoLiteURL, "https://example.test/ipinfo.mmdb"},
		{"geodb.ipinfo_min_bytes", cfg.GeoDB.IPInfoMinBytes, int64(12345)},
		{"geodb.global_geo_enabled", cfg.GeoDB.GlobalGeoEnabled, false},
		{"geodb.global_geo_min_bytes", cfg.GeoDB.GlobalGeoMinBytes, int64(6789)},
		{"geodb.ip2location_download_token", cfg.GeoDB.IP2LocationDownloadToken, "tok_ip2loc"},
	}
	for _, c := range checks {
		if c.got != c.want {
			t.Errorf("%s: 配置未生效，got %v, want %v", c.key, c.got, c.want)
		}
	}

	if len(cfg.Server.TrustedProxies) != 1 || cfg.Server.TrustedProxies[0] != "10.0.0.1" {
		t.Errorf("server.trusted_proxies: 配置未生效，got %v", cfg.Server.TrustedProxies)
	}
	if len(cfg.CORS.AllowOrigins) != 1 || cfg.CORS.AllowOrigins[0] != "https://example.test" {
		t.Errorf("cors.allow_origins: 配置未生效，got %v", cfg.CORS.AllowOrigins)
	}
	if len(cfg.CORS.AllowHeaders) != 1 || cfg.CORS.AllowHeaders[0] != "X-Custom" {
		t.Errorf("cors.allow_headers: 配置未生效，got %v", cfg.CORS.AllowHeaders)
	}
	if len(cfg.Reputation.DNSBLZones) != 2 || cfg.Reputation.DNSBLZones[0] != "bl.spamcop.net" || cfg.Reputation.DNSBLZones[1] != "dnsbl.dronebl.org" {
		t.Errorf("reputation.dnsbl_zones: 配置未生效，got %v", cfg.Reputation.DNSBLZones)
	}
	if len(cfg.GeoDB.GlobalGeoExtraGeofeeds) != 1 || cfg.GeoDB.GlobalGeoExtraGeofeeds[0] != "vultr=https://example.test/geofeed.csv" {
		t.Errorf("geodb.global_geo_extra_geofeeds: 配置未生效，got %v", cfg.GeoDB.GlobalGeoExtraGeofeeds)
	}
}

// 未在配置文件里出现的键要回落到默认值，且默认不放通配 origin。
func TestDefaultsAreSafe(t *testing.T) {
	viper.Reset()
	defer viper.Reset()
	setDefaults()
	var cfg Config
	if err := viper.Unmarshal(&cfg); err != nil {
		t.Fatal(err)
	}
	if len(cfg.CORS.AllowOrigins) != 1 || cfg.CORS.AllowOrigins[0] == "*" {
		t.Errorf("默认 CORS origin 不应是通配: %v", cfg.CORS.AllowOrigins)
	}
	if cfg.CORS.AllowCredentials {
		t.Error("默认不应允许携带凭据")
	}
	if cfg.Server.ProxyHeader != "X-Real-IP" {
		t.Errorf("默认 proxy_header = %q, want X-Real-IP", cfg.Server.ProxyHeader)
	}
	if cfg.STUN.Addr != ":3478" {
		t.Errorf("默认 stun.addr = %q, want :3478", cfg.STUN.Addr)
	}
	if cfg.GeoDB.ReloadMode != "sighup" || !cfg.GeoDB.IPInfoEnabled || !cfg.GeoDB.GlobalGeoEnabled {
		t.Errorf("默认 geodb 配置异常: %+v", cfg.GeoDB)
	}
}
