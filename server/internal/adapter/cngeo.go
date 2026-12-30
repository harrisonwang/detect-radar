package adapter

import (
	"fmt"
	"net"
)

type CNGeoCalibration struct {
	Country      string `maxminddb:"country"`
	Province     string `maxminddb:"province"`
	City         string `maxminddb:"city"`
	ISP          string `maxminddb:"isp"`
	NetworkType  string `maxminddb:"network_type"`
	OverrideGeo  bool   `maxminddb:"override_geo"`
	ProvinceOnly bool   `maxminddb:"province_only"`
	LockProvince bool   `maxminddb:"lock_province"`
	HQGuard      bool   `maxminddb:"hq_guard"`
	Source       string `maxminddb:"source"`
}

type CNGeoCalibrator struct {
	mmdb *mmdbHolder
}

func NewCNGeoCalibrator(path string) (*CNGeoCalibrator, error) {
	h, err := newMMDBHolder("CNGeoCalibrator", "中国地理校准库", path, true)
	if err != nil {
		return nil, fmt.Errorf("open cn geo calibration db: %w", err)
	}
	if h == nil {
		return nil, nil
	}
	return &CNGeoCalibrator{mmdb: h}, nil
}

func (c *CNGeoCalibrator) Reload() error {
	if c == nil {
		return nil
	}
	return c.mmdb.reload(true)
}

func (c *CNGeoCalibrator) Lookup(ip string) (*CNGeoCalibration, bool) {
	if c == nil {
		return nil, false
	}
	parsed := net.ParseIP(ip)
	if parsed == nil {
		return nil, false
	}
	var rec CNGeoCalibration
	ok, err := c.mmdb.lookup(parsed, &rec)
	if err != nil || !ok {
		return nil, false
	}
	if rec.Country == "" && rec.Province == "" && rec.ISP == "" && !rec.OverrideGeo && !rec.HQGuard && !rec.LockProvince {
		return nil, false
	}
	return &rec, true
}

func (c *CNGeoCalibrator) Close() error {
	if c == nil {
		return nil
	}
	return c.mmdb.close()
}
