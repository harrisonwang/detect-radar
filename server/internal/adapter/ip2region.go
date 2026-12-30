package adapter

import (
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"strings"
	"sync"

	"github.com/lionsoul2014/ip2region/binding/golang/xdb"
)

type CNGeoResult struct {
	Country  string
	Province string
	City     string
	ISP      string
	ISO      string
	Raw      string
}

func (r CNGeoResult) IsChina() bool {
	return strings.Contains(r.Country, "中国")
}

func parseCNRegion(raw string) CNGeoResult {
	res := CNGeoResult{Raw: raw}
	parts := strings.Split(raw, "|")
	seg := func(i int) string {
		if i >= len(parts) {
			return ""
		}
		s := strings.TrimSpace(parts[i])
		if s == "0" {
			return ""
		}
		return s
	}
	res.Country = seg(0)
	res.Province = seg(1)
	res.City = seg(2)
	res.ISP = seg(3)
	res.ISO = seg(4)
	return res
}

type IP2RegionCN struct {
	v4Path string
	v6Path string
	mu     sync.RWMutex
	v4     *xdb.Searcher
	v6     *xdb.Searcher
	v4Info os.FileInfo
	v6Info os.FileInfo
}

func NewIP2RegionCN(v4Path, v6Path string) (*IP2RegionCN, error) {
	v4Path = strings.TrimSpace(v4Path)
	v6Path = strings.TrimSpace(v6Path)
	if v4Path == "" && v6Path == "" {
		return nil, nil
	}

	cn := &IP2RegionCN{v4Path: v4Path, v6Path: v6Path}
	if v4Path != "" {
		if s, fi, err := loadCNSearcher(xdb.IPv4, v4Path); err != nil {
			log.Printf("[IP2RegionCN] v4 库加载失败，IPv4 CN 层关闭: %v", err)
		} else {
			cn.v4 = s
			cn.v4Info = fi
			log.Printf("[IP2RegionCN] 已加载 CN v4 库: %s", v4Path)
		}
	}
	if v6Path != "" {
		if s, fi, err := loadCNSearcher(xdb.IPv6, v6Path); err != nil {
			log.Printf("[IP2RegionCN] v6 库加载失败，IPv6 CN 层关闭: %v", err)
		} else {
			cn.v6 = s
			cn.v6Info = fi
			log.Printf("[IP2RegionCN] 已加载 CN v6 库: %s", v6Path)
		}
	}
	if cn.v4 == nil && cn.v6 == nil {
		return nil, nil
	}
	return cn, nil
}

func loadCNSearcher(version *xdb.Version, path string) (*xdb.Searcher, os.FileInfo, error) {
	fi, err := os.Stat(path)
	if err != nil {
		return nil, nil, err
	}
	buf, err := xdb.LoadContentFromFile(path)
	if err != nil {
		return nil, nil, err
	}
	s, err := xdb.NewWithBuffer(version, buf)
	if err != nil {
		return nil, nil, err
	}
	return s, fi, nil
}

func (c *IP2RegionCN) Reload() error {
	if c == nil {
		return nil
	}
	var errs []error
	if err := c.reloadSlot(xdb.IPv4, c.v4Path, "v4", true); err != nil {
		errs = append(errs, err)
	}
	if err := c.reloadSlot(xdb.IPv6, c.v6Path, "v6", false); err != nil {
		errs = append(errs, err)
	}
	if len(errs) > 0 {
		return fmt.Errorf("reload ip2region: %v", errs)
	}
	return nil
}

func (c *IP2RegionCN) reloadSlot(version *xdb.Version, path, label string, isV4 bool) error {
	if path == "" {
		return nil
	}
	fi, err := os.Stat(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			c.mu.RLock()
			hasSearcher := (isV4 && c.v4 != nil) || (!isV4 && c.v6 != nil)
			c.mu.RUnlock()
			if !hasSearcher {
				return nil
			}
			return fmt.Errorf("%s missing at %s; keeping existing searcher", label, path)
		}
		return fmt.Errorf("%s stat: %w", label, err)
	}
	c.mu.RLock()
	var unchanged bool
	if isV4 {
		unchanged = c.v4 != nil && sameFileState(c.v4Info, fi)
	} else {
		unchanged = c.v6 != nil && sameFileState(c.v6Info, fi)
	}
	c.mu.RUnlock()
	if unchanged {
		return nil
	}

	next, fi2, err := loadCNSearcher(version, path)
	if err != nil {
		return fmt.Errorf("%s open: %w", label, err)
	}

	c.mu.Lock()
	var old *xdb.Searcher
	if isV4 {
		old, c.v4, c.v4Info = c.v4, next, fi2
	} else {
		old, c.v6, c.v6Info = c.v6, next, fi2
	}
	c.mu.Unlock()

	if old != nil {
		old.Close()
	}
	log.Printf("[IP2RegionCN] 已热重载 CN %s 库: %s", label, path)
	return nil
}

func (c *IP2RegionCN) Lookup(ip string) (*CNGeoResult, bool) {
	if c == nil {
		return nil, false
	}
	parsed := net.ParseIP(ip)
	if parsed == nil {
		return nil, false
	}
	c.mu.RLock()
	defer c.mu.RUnlock()
	searcher := c.v4
	if parsed.To4() == nil {
		searcher = c.v6
	}
	if searcher == nil {
		return nil, false
	}
	raw, err := searcher.Search(ip)
	if err != nil || raw == "" {
		return nil, false
	}
	res := parseCNRegion(raw)
	if !res.IsChina() {
		return nil, false
	}
	return &res, true
}

func (c *IP2RegionCN) Close() error {
	if c == nil {
		return nil
	}
	c.mu.Lock()
	v4, v6 := c.v4, c.v6
	c.v4, c.v6 = nil, nil
	c.v4Info, c.v6Info = nil, nil
	c.mu.Unlock()
	if v4 != nil {
		v4.Close()
	}
	if v6 != nil {
		v6.Close()
	}
	return nil
}
