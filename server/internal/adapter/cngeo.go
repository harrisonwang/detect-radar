package adapter

import (
	"errors"
	"fmt"
	"log"
	"net"
	"os"

	"github.com/oschwald/maxminddb-golang"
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
	db *maxminddb.Reader
}

func NewCNGeoCalibrator(path string) (*CNGeoCalibrator, error) {
	if path == "" {
		return nil, nil
	}
	if _, err := os.Stat(path); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, fmt.Errorf("stat cn geo calibration db: %w", err)
	}
	r, err := maxminddb.Open(path)
	if err != nil {
		return nil, fmt.Errorf("open cn geo calibration db: %w", err)
	}
	log.Printf("[CNGeoCalibrator] 已加载中国地理校准库: %s", path)
	return &CNGeoCalibrator{db: r}, nil
}

func NewCNGeoCalibratorFromBytes(data []byte) (*CNGeoCalibrator, error) {
	r, err := maxminddb.FromBytes(data)
	if err != nil {
		return nil, fmt.Errorf("open cn geo calibration db from bytes: %w", err)
	}
	return &CNGeoCalibrator{db: r}, nil
}

func (c *CNGeoCalibrator) Lookup(ip string) (*CNGeoCalibration, bool) {
	if c == nil || c.db == nil {
		return nil, false
	}
	parsed := net.ParseIP(ip)
	if parsed == nil {
		return nil, false
	}
	var rec CNGeoCalibration
	if err := c.db.Lookup(parsed, &rec); err != nil {
		return nil, false
	}
	if rec.Country == "" && rec.Province == "" && rec.ISP == "" && !rec.OverrideGeo && !rec.HQGuard && !rec.LockProvince {
		return nil, false
	}
	return &rec, true
}

func (c *CNGeoCalibrator) Close() error {
	if c == nil || c.db == nil {
		return nil
	}
	return c.db.Close()
}
