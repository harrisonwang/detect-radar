package ipintel

import (
	"bytes"
	"database/sql"
	"errors"
	"fmt"
	"net/netip"
	"strings"

	_ "modernc.org/sqlite"

	"detect-radar/internal/model"
)

const expectedServingSchemaVersion = "5"

var (
	ErrServingSchemaMismatch = errors.New("serving database schema_version mismatch")
	ErrServingInvalidIP      = errors.New("invalid IP address")
	ErrServingNonPublicIP    = errors.New("non-public IP address")
)

const (
	servingNetUsageUnknown     uint8 = 0
	servingNetUsageResidential uint8 = 1
	servingNetUsageBusiness    uint8 = 2
	servingNetUsageEducation   uint8 = 3
	servingNetUsageGovernment  uint8 = 4
	servingNetUsageHosting     uint8 = 5
	servingNetUsageTraveler    uint8 = 6
	servingNetUsageCellular    uint8 = 7
)

const (
	servingAccessUnknown   uint8 = 0
	servingAccessFixed     uint8 = 1
	servingAccessMobile    uint8 = 2
	servingAccessSatellite uint8 = 3
	servingAccessDialup    uint8 = 4
)

const (
	servingRIRARIN    uint8 = 1
	servingRIRRIPE    uint8 = 2
	servingRIRAPNIC   uint8 = 3
	servingRIRLACNIC  uint8 = 4
	servingRIRAFRINIC uint8 = 5
)

const (
	servingSideTagICloudRelay uint8 = 1 << 0
	servingSideTagWARP        uint8 = 1 << 1
	servingSideTagCDN         uint8 = 1 << 2
	servingSideTagDualISP     uint8 = 1 << 3
	servingSideTagSingleISP   uint8 = 1 << 4
)

const (
	servingTraitCDN               int = 1 << 1
	servingTraitPrivacyRelay      int = 1 << 2
	servingTraitWARP              int = 1 << 3
	servingTraitEnterpriseGateway int = 1 << 4
	servingTraitVPN               int = 1 << 5
	servingTraitPublicProxy       int = 1 << 6
	servingTraitResidentialProxy  int = 1 << 7
	servingTraitTorExit           int = 1 << 8
)

const (
	servingStatusFallback    uint8 = 0
	servingStatusResolved    uint8 = 1
	servingStatusISPFallback uint8 = 2
	servingStatusConflict    uint8 = 3
)

const (
	servingFallbackNone uint8 = 0
)

const (
	servingFlagIsLeased        uint8 = 1 << 0
	servingFlagIsAnycast       uint8 = 1 << 1
	servingFlagIsLeasedRPKI    uint8 = 1 << 2
	servingFlagIsLeasedCAIDA   uint8 = 1 << 3
	servingFlagBothRegistryISP uint8 = 1 << 4
)

type ServingRecord struct {
	IP              string
	IPVersion       uint8
	Routed          bool
	CIDR            string
	UsageType       model.UsageType
	AccessType      model.AccessType
	SideTags        []model.ExitSideTag
	StatusCode      uint8
	FallbackReason  uint8
	Confidence      uint8
	RIR             string
	RegistryCountry string
	ProviderKey     string
	IsAnycast       bool
	IsLeased        bool
	IsLeasedRPKI    bool
	IsLeasedCAIDA   bool
	IsCDN           bool
	IsWARP          bool
	BothRegistryISP bool
	Privacy         model.IPPrivacy
	ASN             *model.ServingASN
	Registrant      *model.ServingRegistrant
}

// NeedsDeepScan mirrors ip-intel-lab's ComputeNeedsDeepScan: fast-resolved
// Schema 5 records with confidence >= 80 and no fallback reason never trigger
// remote L3 API calls.
func (r *ServingRecord) NeedsDeepScan() bool {
	if r == nil || !r.Routed {
		return true
	}
	if r.StatusCode != servingStatusResolved || r.FallbackReason != servingFallbackNone {
		return true
	}
	return r.Confidence < 80
}

type ServingReader struct {
	db        *sql.DB
	meta      model.ServingMeta
	providers map[uint16]string
}

func OpenServingReader(path string) (*ServingReader, error) {
	cleanPath := strings.TrimSpace(path)
	if cleanPath == "" {
		return nil, fmt.Errorf("empty serving_db_path")
	}
	fileHash, err := hashFileSHA256(cleanPath)
	if err != nil {
		return nil, fmt.Errorf("open serving db %s: %w", cleanPath, err)
	}

	dsn := fmt.Sprintf("file:%s?mode=ro&_pragma=query_only(1)&_pragma=busy_timeout(2000)", cleanPath)
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("sql.Open serving db: %w", err)
	}
	db.SetMaxOpenConns(4)
	db.SetMaxIdleConns(4)

	if err := db.Ping(); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("ping serving db: %w", err)
	}

	meta, err := readServingMeta(db, fileHash)
	if err != nil {
		_ = db.Close()
		return nil, err
	}

	provs := make(map[uint16]string)
	rows, err := db.Query(`SELECT provider_id, provider_key FROM ip_intel_providers`)
	if err == nil {
		for rows.Next() {
			var id uint16
			var key string
			if err := rows.Scan(&id, &key); err == nil {
				provs[id] = key
			}
		}
		_ = rows.Close()
	}

	return &ServingReader{
		db:        db,
		meta:      meta,
		providers: provs,
	}, nil
}

func (r *ServingReader) Close() error {
	if r == nil || r.db == nil {
		return nil
	}
	return r.db.Close()
}

func (r *ServingReader) Meta() model.ServingMeta {
	if r == nil {
		return model.ServingMeta{}
	}
	return r.meta
}

func (r *ServingReader) VersionKey() string {
	if r == nil {
		return ""
	}
	if len(r.meta.SHA256) >= 12 {
		return fmt.Sprintf("s%d-%s", r.meta.SchemaVersion, r.meta.SHA256[:12])
	}
	return fmt.Sprintf("s%d-%d", r.meta.SchemaVersion, r.meta.BuiltAt)
}

func (r *ServingReader) Lookup(rawIP string) (*ServingRecord, error) {
	if r == nil || r.db == nil {
		return nil, fmt.Errorf("serving reader not initialized")
	}
	addr, err := netip.ParseAddr(strings.TrimSpace(rawIP))
	if err != nil {
		return nil, ErrServingInvalidIP
	}
	addr = addr.Unmap()
	if !isServingPublicAddr(addr) {
		return nil, ErrServingNonPublicIP
	}

	ipBlob, ipVer := addrToBlob(addr)

	var (
		sBlob, eBlob   []byte
		asnNum         uint32
		registrantID   uint32
		providerID     uint16
		rirCode        uint8
		regCountry     string
		netUsage       uint8
		accessCode     uint8
		statusCode     uint8
		traitMask      int
		flagsMask      uint8
		fallbackReason uint8
		sideTagMask    uint8
		confidence     uint8
	)

	err = r.db.QueryRow(`
		SELECT ip_start, ip_end, asn, registrant_id, provider_id,
		       rir_id, reg_country, network_usage, access_type, status_code,
		       trait_mask, flags_mask, fallback_reason, side_tag_mask, confidence
		FROM ip_intel_ranges
		WHERE ip_version = ? AND ip_start <= ?
		ORDER BY ip_start DESC
		LIMIT 1
	`, ipVer, ipBlob).Scan(
		&sBlob, &eBlob, &asnNum, &registrantID, &providerID,
		&rirCode, &regCountry, &netUsage, &accessCode, &statusCode,
		&traitMask, &flagsMask, &fallbackReason, &sideTagMask, &confidence,
	)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}

	hasL1 := err == nil && bytes.Compare(eBlob, ipBlob) >= 0

	ovTraits, ovProvider := r.lookupL2Overlays(ipVer, ipBlob)
	if !hasL1 && ovTraits == 0 {
		return &ServingRecord{
			IP:         addr.String(),
			IPVersion:  ipVer,
			Routed:     false,
			UsageType:  model.UsageTypeUnknown,
			AccessType: model.AccessUnknown,
		}, nil
	}

	rec := &ServingRecord{
		IP:        addr.String(),
		IPVersion: ipVer,
		Routed:    hasL1,
	}

	providerKey := r.populateServingL1Record(rec, hasL1, sBlob, eBlob, providerID, rirCode, regCountry, netUsage, accessCode, statusCode, flagsMask, fallbackReason, sideTagMask, confidence)

	if ovTraits != 0 {
		traitMask |= ovTraits
		if providerKey == "" {
			providerKey = ovProvider
		}
	}

	rec.ProviderKey = providerKey
	rec.IsCDN = (traitMask&servingTraitCDN) != 0 || hasElem(rec.SideTags, model.SideTagCDN)
	rec.IsWARP = (traitMask&servingTraitWARP) != 0 || hasElem(rec.SideTags, model.SideTagWARP)
	rec.Privacy = decodeServingPrivacy(traitMask, providerKey)

	if hasL1 && asnNum > 0 {
		rec.ASN = r.lookupASN(asnNum)
	}
	if hasL1 && registrantID > 0 {
		rec.Registrant = r.lookupRegistrant(registrantID, rec.ASN)
	} else if hasL1 && rec.ASN != nil && rec.ASN.OrgName != "" {
		rec.Registrant = &model.ServingRegistrant{
			Name:      rec.ASN.OrgName,
			Domain:    rec.ASN.Domain,
			Country:   rec.ASN.Country,
			Type:      rec.ASN.Type,
			SameAsASN: true,
		}
	}

	rawLeased := hasL1 && (flagsMask&servingFlagIsLeased) != 0
	rec.IsLeasedRPKI = hasL1 && (flagsMask&servingFlagIsLeasedRPKI) != 0
	rec.IsLeasedCAIDA = hasL1 && (flagsMask&servingFlagIsLeasedCAIDA) != 0
	rec.IsLeased = rawLeased && !shouldSuppressLeasedFlag(rec)

	return rec, nil
}

// shouldSuppressLeasedFlag prevents carrier mobile/internal-group RPKI delegation
// (e.g. China Mobile parent group authorizing provincial ASNs) from being misreported
// as third-party datacenter IP leasing.
func shouldSuppressLeasedFlag(rec *ServingRecord) bool {
	if rec == nil {
		return true
	}
	if rec.UsageType == model.UsageTypeCellular || rec.AccessType == model.AccessMobile {
		return true
	}
	if rec.BothRegistryISP && rec.UsageType == model.UsageTypeResidential {
		return true
	}
	if rec.UsageType == model.UsageTypeResidential && rec.Registrant != nil && rec.Registrant.SameAsASN {
		return true
	}
	return false
}

func (r *ServingReader) lookupL2Overlays(ipVer uint8, ipBlob []byte) (int, string) {
	rows, err := r.db.Query(`
		SELECT ip_end, trait_bit, provider_key
		FROM ip_intel_overlays
		WHERE ip_version = ? AND ip_start <= ?
		ORDER BY ip_start DESC
		LIMIT 4
	`, ipVer, ipBlob)
	if err != nil {
		return 0, ""
	}
	defer rows.Close()

	var traitMask int
	var firstProvider string
	for rows.Next() {
		var eBlob []byte
		var tBit int
		var prov string
		if err := rows.Scan(&eBlob, &tBit, &prov); err == nil && bytes.Compare(eBlob, ipBlob) >= 0 {
			traitMask |= tBit
			if firstProvider == "" && prov != "" {
				firstProvider = prov
			}
		}
	}
	return traitMask, firstProvider
}

func (r *ServingReader) lookupASN(asn uint32) *model.ServingASN {
	var a model.ServingASN
	var mixed int
	err := r.db.QueryRow(`
		SELECT asn, as_name, org_name, domain, country, rir, asn_type, asn_role,
		       is_mixed_asn, canonical_brand, bgp_customer_cnt, bgp_v4_prefix_cnt, bgp_v6_prefix_cnt
		FROM ip_intel_asns
		WHERE asn = ?
	`, asn).Scan(
		&a.Number, &a.ASName, &a.OrgName, &a.Domain, &a.Country, &a.RIR,
		&a.Type, &a.Role, &mixed, &a.CanonicalBrand,
		&a.CustomerCount, &a.V4PrefixCount, &a.V6PrefixCount,
	)
	if err != nil {
		return &model.ServingASN{Number: asn, Type: "unknown", Role: "unknown"}
	}
	a.IsMixed = mixed != 0
	a.Country = strings.ToUpper(strings.TrimSpace(a.Country))
	a.RIR = strings.ToLower(strings.TrimSpace(a.RIR))
	return &a
}

func (r *ServingReader) lookupRegistrant(orgID uint32, asn *model.ServingASN) *model.ServingRegistrant {
	var reg model.ServingRegistrant
	err := r.db.QueryRow(`
		SELECT org_name, domain, country, org_type
		FROM ip_intel_orgs
		WHERE org_id = ?
	`, orgID).Scan(&reg.Name, &reg.Domain, &reg.Country, &reg.Type)
	if err != nil || strings.TrimSpace(reg.Name) == "" {
		return nil
	}
	reg.Country = strings.ToUpper(strings.TrimSpace(reg.Country))
	if asn != nil && asn.OrgName != "" {
		reg.SameAsASN = strings.EqualFold(strings.TrimSpace(reg.Name), strings.TrimSpace(asn.OrgName))
	}
	return &reg
}

func (r *ServingReader) populateServingL1Record(
	rec *ServingRecord, hasL1 bool, sBlob, eBlob []byte, providerID uint16,
	rirCode uint8, regCountry string, netUsage, accessCode, statusCode, flagsMask, fallbackReason, sideTagMask, confidence uint8,
) string {
	if !hasL1 {
		rec.UsageType = model.UsageTypeHosting
		rec.AccessType = model.AccessUnknown
		rec.StatusCode = servingStatusResolved
		rec.Confidence = 95
		return ""
	}
	startAddr, okS := blobToAddr(sBlob)
	endAddr, okE := blobToAddr(eBlob)
	if okS && okE {
		rec.CIDR = formatRangeOrCIDR(startAddr, endAddr)
	}
	rec.UsageType = decodeServingUsage(netUsage)
	rec.AccessType = decodeServingAccess(accessCode)
	rec.StatusCode = statusCode
	rec.FallbackReason = fallbackReason
	rec.Confidence = confidence
	rec.RIR = decodeServingRIR(rirCode)
	rec.RegistryCountry = strings.ToUpper(strings.TrimSpace(regCountry))
	rec.IsAnycast = (flagsMask & servingFlagIsAnycast) != 0
	rec.BothRegistryISP = (flagsMask & servingFlagBothRegistryISP) != 0
	rec.SideTags = decodeServingSideTags(sideTagMask)
	return r.providers[providerID]
}
