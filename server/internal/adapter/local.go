package adapter

import (
	"context"
	"fmt"
	"log"
	"net"
	"time"

	"detect-radar/internal/model"
)

type CityRecord struct {
	City struct {
		GeonameID uint              `maxminddb:"geoname_id"`
		Names     map[string]string `maxminddb:"names"`
	} `maxminddb:"city"`

	Continent struct {
		Code      string            `maxminddb:"code"`
		GeonameID uint              `maxminddb:"geoname_id"`
		Names     map[string]string `maxminddb:"names"`
	} `maxminddb:"continent"`

	Country struct {
		GeonameID         uint              `maxminddb:"geoname_id"`
		IsoCode           string            `maxminddb:"iso_code"`
		IsInEuropeanUnion bool              `maxminddb:"is_in_european_union"`
		Names             map[string]string `maxminddb:"names"`
	} `maxminddb:"country"`

	Location struct {
		AccuracyRadius uint16  `maxminddb:"accuracy_radius"`
		Latitude       float64 `maxminddb:"latitude"`
		Longitude      float64 `maxminddb:"longitude"`
		TimeZone       string  `maxminddb:"time_zone"`
	} `maxminddb:"location"`

	Postal struct {
		Code string `maxminddb:"code"`
	} `maxminddb:"postal"`

	RegisteredCountry struct {
		GeonameID uint              `maxminddb:"geoname_id"`
		IsoCode   string            `maxminddb:"iso_code"`
		Names     map[string]string `maxminddb:"names"`
	} `maxminddb:"registered_country"`

	Subdivisions []struct {
		GeonameID uint              `maxminddb:"geoname_id"`
		IsoCode   string            `maxminddb:"iso_code"`
		Names     map[string]string `maxminddb:"names"`
	} `maxminddb:"subdivisions"`
}

type ASNRecord struct {
	ASNumber uint64 `maxminddb:"autonomous_system_number"`
	ASOrg    string `maxminddb:"autonomous_system_organization"`
}

type LocalAdapter struct {
	cityDB *mmdbHolder
	asnDB  *mmdbHolder
}

func NewLocalAdapter(cityPath, asnPath string) (*LocalAdapter, error) {
	var cityDB, asnDB *mmdbHolder
	var err error

	if cityPath != "" {
		cityDB, err = newMMDBHolder("LocalAdapter", "城市数据库", cityPath, false)
		if err != nil {
			return nil, fmt.Errorf("failed to open city database: %w", err)
		}
	}

	if asnPath != "" {
		asnDB, err = newMMDBHolder("LocalAdapter", "ASN 数据库", asnPath, false)
		if err != nil {
			if cityDB != nil {
				_ = cityDB.close()
			}
			return nil, fmt.Errorf("failed to open ASN database: %w", err)
		}
	}

	if cityDB == nil && asnDB == nil {
		return nil, fmt.Errorf("at least one database (city or ASN) is required")
	}

	return &LocalAdapter{
		cityDB: cityDB,
		asnDB:  asnDB,
	}, nil
}

func (a *LocalAdapter) Name() string { return "local" }

func (a *LocalAdapter) Tier() string { return "L1" }

func (a *LocalAdapter) Reload() error {
	if a == nil {
		return nil
	}
	var errs []error
	if a.cityDB != nil {
		if err := a.cityDB.reload(true); err != nil {
			errs = append(errs, fmt.Errorf("city db: %w", err))
		}
	}
	if a.asnDB != nil {
		if err := a.asnDB.reload(true); err != nil {
			errs = append(errs, fmt.Errorf("asn db: %w", err))
		}
	}
	if len(errs) > 0 {
		return fmt.Errorf("reload local adapter: %v", errs)
	}
	return nil
}

func (a *LocalAdapter) Lookup(ctx context.Context, ip string) (*model.IPIntel, error) {
	parsedIP := net.ParseIP(ip)
	if parsedIP == nil {
		return nil, fmt.Errorf("invalid IP address: %s", ip)
	}

	intel := &model.IPIntel{
		IP:        ip,
		Source:    "local",
		Tier:      "L1",
		FetchedAt: time.Now(),
	}

	if a.cityDB != nil {
		if err := a.lookupCity(parsedIP, intel); err != nil {
			log.Printf("[LocalAdapter] 城市数据库查询失败 IP=%s: %v", ip, err)
		}
	}

	if a.asnDB != nil {
		if err := a.lookupASN(parsedIP, intel); err != nil {
			log.Printf("[LocalAdapter] ASN 数据库查询失败 IP=%s: %v", ip, err)
		}
	}

	return intel, nil
}

func (a *LocalAdapter) lookupCity(ip net.IP, intel *model.IPIntel) error {
	var record CityRecord
	ok, err := a.cityDB.lookup(ip, &record)
	if err != nil || !ok {
		return err
	}

	intel.Country = record.Country.IsoCode
	zhCountry := getLocalizedName(record.Country.Names, "zh-CN")
	enCountry := getLocalizedName(record.Country.Names, "en")
	zhCity := getLocalizedName(record.City.Names, "zh-CN")
	enCity := getLocalizedName(record.City.Names, "en")
	var zhRegion, enRegion string
	if len(record.Subdivisions) > 0 {
		zhRegion = getLocalizedName(record.Subdivisions[0].Names, "zh-CN")
		enRegion = getLocalizedName(record.Subdivisions[0].Names, "en")
	}

	intel.CountryName = firstNonEmpty(zhCountry, enCountry)
	intel.City = firstNonEmpty(zhCity, enCity)
	intel.Region = firstNonEmpty(zhRegion, enRegion)
	if zhCountry != "" || zhRegion != "" || zhCity != "" {
		intel.GeoZH = &model.LocalizedGeo{
			CountryName: zhCountry,
			Region:      zhRegion,
			City:        zhCity,
		}
	}
	if enCountry != "" || enRegion != "" || enCity != "" {
		intel.GeoEN = &model.LocalizedGeo{
			CountryName: enCountry,
			Region:      enRegion,
			City:        enCity,
		}
	}

	intel.Latitude = record.Location.Latitude
	intel.Longitude = record.Location.Longitude
	intel.Timezone = record.Location.TimeZone
	intel.Postal = record.Postal.Code

	return nil
}

func getLocalizedName(names map[string]string, preferredLangs ...string) string {
	if names == nil {
		return ""
	}
	for _, lang := range preferredLangs {
		if name, ok := names[lang]; ok && name != "" {
			return name
		}
	}
	return ""
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}

func (a *LocalAdapter) lookupASN(ip net.IP, intel *model.IPIntel) error {
	var record ASNRecord
	ok, err := a.asnDB.lookup(ip, &record)
	if err != nil || !ok {
		return err
	}

	if record.ASNumber > 0 {
		intel.ASN = fmt.Sprintf("AS%d", record.ASNumber)
	}
	if record.ASOrg != "" {
		intel.Org = record.ASOrg
	}

	return nil
}

func (a *LocalAdapter) Close() error {
	var errs []error

	if a.cityDB != nil {
		if err := a.cityDB.close(); err != nil {
			errs = append(errs, err)
		}
	}

	if a.asnDB != nil {
		if err := a.asnDB.close(); err != nil {
			errs = append(errs, err)
		}
	}

	if len(errs) > 0 {
		return fmt.Errorf("errors closing databases: %v", errs)
	}

	return nil
}
