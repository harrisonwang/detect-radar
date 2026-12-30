package adapter

import (
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/oschwald/maxminddb-golang"
)

func sameFileState(a, b os.FileInfo) bool {
	if a == nil || b == nil {
		return false
	}
	return os.SameFile(a, b) && a.Size() == b.Size() && a.ModTime().Equal(b.ModTime())
}

func formatMMDBEpoch(epoch uint) string {
	if epoch == 0 {
		return "unknown"
	}
	return time.Unix(int64(epoch), 0).UTC().Format(time.RFC3339)
}

func openValidatedMMDB(path string) (*maxminddb.Reader, os.FileInfo, error) {
	fi, err := os.Stat(path)
	if err != nil {
		return nil, nil, err
	}
	r, err := maxminddb.Open(path)
	if err != nil {
		return nil, nil, err
	}
	if r.Metadata.NodeCount == 0 {
		_ = r.Close()
		return nil, nil, fmt.Errorf("mmdb has zero nodes: %s", path)
	}
	var probe any
	if err := r.Lookup(net.IPv4(1, 1, 1, 1), &probe); err != nil {
		_ = r.Close()
		return nil, nil, fmt.Errorf("mmdb ipv4 sanity lookup failed: %w", err)
	}
	if r.Metadata.IPVersion == 6 {
		if err := r.Lookup(net.ParseIP("2606:4700:4700::1111"), &probe); err != nil {
			_ = r.Close()
			return nil, nil, fmt.Errorf("mmdb ipv6 sanity lookup failed: %w", err)
		}
	}
	return r, fi, nil
}

// mmdbHolder manages a hot-reloadable MaxMind DB handle.
// Reads take RLock so old mmap handles are only closed after all active lookups return.
type mmdbHolder struct {
	tag      string
	label    string
	path     string
	mu       sync.RWMutex
	db       *maxminddb.Reader
	fileInfo os.FileInfo
}

func newMMDBHolder(tag, label, path string, allowMissing bool) (*mmdbHolder, error) {
	path = strings.TrimSpace(path)
	if path == "" {
		return nil, nil
	}
	h := &mmdbHolder{tag: tag, label: label, path: path}
	if err := h.reload(false); err != nil {
		if allowMissing && errors.Is(err, os.ErrNotExist) {
			log.Printf("[%s] 暂未找到%s（已保留配置，收到 SIGHUP 后自动热加载）: %s", tag, label, path)
			return h, nil
		}
		return nil, err
	}
	return h, nil
}

func (h *mmdbHolder) reload(isReload bool) error {
	if h == nil || h.path == "" {
		return nil
	}
	fi, err := os.Stat(h.path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			if !isReload {
				return err
			}
			h.mu.RLock()
			hasDB := h.db != nil
			h.mu.RUnlock()
			if hasDB {
				return fmt.Errorf("%s missing at %s; keeping existing reader", h.tag, h.path)
			}
			return nil
		}
		return fmt.Errorf("stat %s: %w", h.tag, err)
	}

	h.mu.RLock()
	unchanged := h.db != nil && sameFileState(h.fileInfo, fi)
	h.mu.RUnlock()
	if unchanged {
		return nil
	}

	newDB, fi2, err := openValidatedMMDB(h.path)
	if err != nil {
		return err
	}

	h.mu.Lock()
	old := h.db
	h.db = newDB
	h.fileInfo = fi2
	h.mu.Unlock()

	if old != nil {
		if closeErr := old.Close(); closeErr != nil {
			log.Printf("[%s] 关闭旧地理库句柄警告: %v", h.tag, closeErr)
		}
	}

	if isReload {
		log.Printf("[%s] 已热重载%s: %s (built=%s)", h.tag, h.label, h.path, formatMMDBEpoch(newDB.Metadata.BuildEpoch))
	} else {
		log.Printf("[%s] 已加载%s: %s (built=%s)", h.tag, h.label, h.path, formatMMDBEpoch(newDB.Metadata.BuildEpoch))
	}
	return nil
}

func (h *mmdbHolder) lookup(ip net.IP, dst any) (bool, error) {
	if h == nil {
		return false, nil
	}
	h.mu.RLock()
	defer h.mu.RUnlock()
	if h.db == nil {
		return false, nil
	}
	if err := h.db.Lookup(ip, dst); err != nil {
		return false, err
	}
	return true, nil
}

func (h *mmdbHolder) close() error {
	if h == nil {
		return nil
	}
	h.mu.Lock()
	old := h.db
	h.db = nil
	h.fileInfo = nil
	h.mu.Unlock()
	if old == nil {
		return nil
	}
	return old.Close()
}

type IPInfoLiteRecord struct {
	ASN           string `maxminddb:"asn"`
	ASName        string `maxminddb:"as_name"`
	ASDomain      string `maxminddb:"as_domain"`
	CountryCode   string `maxminddb:"country_code"`
	Country       string `maxminddb:"country"`
	ContinentCode string `maxminddb:"continent_code"`
	Continent     string `maxminddb:"continent"`
}

type IPInfoLiteReader struct {
	mmdb *mmdbHolder
}

func NewIPInfoLiteReader(path string) (*IPInfoLiteReader, error) {
	h, err := newMMDBHolder("IPInfoLite", "海外国家级地理库", path, true)
	if err != nil {
		return nil, fmt.Errorf("open ipinfo lite db: %w", err)
	}
	if h == nil {
		return nil, nil
	}
	return &IPInfoLiteReader{mmdb: h}, nil
}

func (r *IPInfoLiteReader) Reload() error {
	if r == nil {
		return nil
	}
	return r.mmdb.reload(true)
}

func (r *IPInfoLiteReader) Lookup(ip string) (*IPInfoLiteRecord, bool) {
	if r == nil {
		return nil, false
	}
	parsed := net.ParseIP(ip)
	if parsed == nil {
		return nil, false
	}
	var rec IPInfoLiteRecord
	ok, err := r.mmdb.lookup(parsed, &rec)
	if err != nil || !ok {
		return nil, false
	}
	rec.CountryCode = strings.ToUpper(strings.TrimSpace(rec.CountryCode))
	if len(rec.CountryCode) != 2 {
		return nil, false
	}
	return &rec, true
}

func (r *IPInfoLiteReader) Close() error {
	if r == nil {
		return nil
	}
	return r.mmdb.close()
}

type GlobalGeoRecord struct {
	Country    string `maxminddb:"country"`
	RegionCode string `maxminddb:"region_code"`
	Region     string `maxminddb:"region"`
	City       string `maxminddb:"city"`
	Postal     string `maxminddb:"postal"`
	Source     string `maxminddb:"source"`
}

type GlobalGeoReader struct {
	mmdb *mmdbHolder
}

func NewGlobalGeoReader(path string) (*GlobalGeoReader, error) {
	h, err := newMMDBHolder("GlobalGeo", "海外官方 Geofeed 地理校准库", path, true)
	if err != nil {
		return nil, fmt.Errorf("open global geo db: %w", err)
	}
	if h == nil {
		return nil, nil
	}
	return &GlobalGeoReader{mmdb: h}, nil
}

func (r *GlobalGeoReader) Reload() error {
	if r == nil {
		return nil
	}
	return r.mmdb.reload(true)
}

func (r *GlobalGeoReader) Lookup(ip string) (*GlobalGeoRecord, bool) {
	if r == nil {
		return nil, false
	}
	parsed := net.ParseIP(ip)
	if parsed == nil {
		return nil, false
	}
	var rec GlobalGeoRecord
	ok, err := r.mmdb.lookup(parsed, &rec)
	if err != nil || !ok {
		return nil, false
	}
	rec.Country = strings.ToUpper(strings.TrimSpace(rec.Country))
	if len(rec.Country) != 2 {
		return nil, false
	}
	return &rec, true
}

func (r *GlobalGeoReader) Close() error {
	if r == nil {
		return nil
	}
	return r.mmdb.close()
}
