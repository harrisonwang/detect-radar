package crawler

import (
	"fmt"
	"time"
)

const applePrivateRelayCSVURL = "https://mask-api.icloud.com/egress-ip-ranges.csv"

type ApplePrivateRelayCrawler struct{}

func (c *ApplePrivateRelayCrawler) Name() string {
	return "icloud_private_relay"
}

func (c *ApplePrivateRelayCrawler) Crawl() ([]Range, error) {
	body, err := fetchBytes(applePrivateRelayCSVURL, 30*time.Second)
	if err != nil {
		return nil, fmt.Errorf("获取 Apple iCloud 专用代理列表失败: %w", err)
	}
	return parseApplePrivateRelayCSV(body)
}

func parseApplePrivateRelayCSV(body []byte) ([]Range, error) {
	return parseCollapsedGeofeedCSV(body, "icloud_private_relay", "privacy_relay", nil)
}
