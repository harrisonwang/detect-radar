package crawler

import (
	"bufio"
	"bytes"
	"fmt"
	"net/netip"
	"strings"
	"time"
)

const cloudflareWARPCSVURL = "https://api.cloudflare.com/local-ip-ranges.csv"

type CloudflareWARPCrawler struct{}

func (c *CloudflareWARPCrawler) Name() string {
	return "cloudflare_warp"
}

func (c *CloudflareWARPCrawler) Crawl() ([]Range, error) {
	body, err := fetchBytes(cloudflareWARPCSVURL, 30*time.Second)
	if err != nil {
		return nil, fmt.Errorf("获取 Cloudflare WARP 出口列表失败: %w", err)
	}
	cdnV4, err := fetchBytes(cloudflareIPv4URL, 20*time.Second)
	if err != nil {
		return nil, fmt.Errorf("获取 Cloudflare CDN IPv4 排除列表失败: %w", err)
	}
	cdnV6, err := fetchBytes(cloudflareIPv6URL, 20*time.Second)
	if err != nil {
		return nil, fmt.Errorf("获取 Cloudflare CDN IPv6 排除列表失败: %w", err)
	}
	cdnPrefixes := append(parsePrefixLines(cdnV4), parsePrefixLines(cdnV6)...)
	return parseCloudflareWARPCSV(body, cdnPrefixes)
}

func parsePrefixLines(body []byte) []netip.Prefix {
	var out []netip.Prefix
	scanner := bufio.NewScanner(bytes.NewReader(body))
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if p, err := netip.ParsePrefix(line); err == nil {
			out = append(out, p.Masked())
		}
	}
	return out
}

func parseCloudflareWARPCSV(body []byte, excludeCDN []netip.Prefix) ([]Range, error) {
	return parseCollapsedGeofeedCSV(body, "cloudflare_warp", "warp", excludeCDN)
}
