package service

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"math/bits"
	"net/netip"
	"os"
	"strconv"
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

type ServingMeta struct {
	SchemaVersion  int    `json:"schema_version"`
	BuiltAt        int64  `json:"built_at"`
	L1RangeCount   int64  `json:"l1_range_count"`
	L2OverlayCount int64  `json:"l2_overlay_count"`
	ASNDictCount   int64  `json:"asn_dict_count"`
	OrgDictCount   int64  `json:"org_dict_count"`
	SHA256         string `json:"sha256"`
}

type ServingASN struct {
	Number         uint32 `json:"number"`
	ASName         string `json:"as_name,omitempty"`
	OrgName        string `json:"org_name,omitempty"`
	Domain         string `json:"domain,omitempty"`
	Country        string `json:"country,omitempty"`
	RIR            string `json:"rir,omitempty"`
	Type           string `json:"type,omitempty"`
	Role           string `json:"role,omitempty"`
	IsMixed        bool   `json:"is_mixed,omitempty"`
	CanonicalBrand string `json:"canonical_brand,omitempty"`
	CustomerCount  int    `json:"customers,omitempty"`
	V4PrefixCount  int    `json:"v4_prefixes,omitempty"`
	V6PrefixCount  int    `json:"v6_prefixes,omitempty"`
}

type ServingRegistrant struct {
	Name      string `json:"name"`
	Domain    string `json:"domain,omitempty"`
	Country   string `json:"country,omitempty"`
	Type      string `json:"type,omitempty"`
	SameAsASN bool   `json:"same_as_asn"`
}

type ServingPrivacy = model.IPPrivacy

type ServingRecord struct {
	IP              string
	IPVersion       uint8
	Routed          bool
	CIDR            string
	UsageType       string
	AccessType      string
	SideTags        []string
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
	ASN             *ServingASN
	Registrant      *ServingRegistrant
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
	meta      ServingMeta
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

func (r *ServingReader) Meta() ServingMeta {
	if r == nil {
		return ServingMeta{}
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
			UsageType:  "unknown",
			AccessType: "unknown",
		}, nil
	}

	rec := &ServingRecord{
		IP:        addr.String(),
		IPVersion: ipVer,
		Routed:    hasL1,
	}

	providerKey := ""
	if hasL1 {
		startAddr, okS := blobToAddr(sBlob)
		endAddr, okE := blobToAddr(eBlob)
		if okS && okE {
			rec.CIDR = formatRangeOrCIDR(startAddr, endAddr)
		}
		providerKey = r.providers[providerID]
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
	} else {
		rec.UsageType = "hosting"
		rec.AccessType = "unknown"
		rec.StatusCode = servingStatusResolved
		rec.Confidence = 95
	}

	if ovTraits != 0 {
		traitMask |= ovTraits
		if providerKey == "" {
			providerKey = ovProvider
		}
	}

	rec.ProviderKey = providerKey
	rec.IsCDN = (traitMask&servingTraitCDN) != 0 || hasString(rec.SideTags, "cdn")
	rec.IsWARP = (traitMask&servingTraitWARP) != 0 || hasString(rec.SideTags, "warp")
	rec.Privacy = decodeServingPrivacy(traitMask, providerKey)

	if hasL1 && asnNum > 0 {
		rec.ASN = r.lookupASN(asnNum)
	}
	if hasL1 && registrantID > 0 {
		rec.Registrant = r.lookupRegistrant(registrantID, rec.ASN)
	} else if hasL1 && rec.ASN != nil && rec.ASN.OrgName != "" {
		rec.Registrant = &ServingRegistrant{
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
	if rec.UsageType == "cellular" || rec.AccessType == "mobile" {
		return true
	}
	if rec.BothRegistryISP && rec.UsageType == "residential" {
		return true
	}
	if rec.UsageType == "residential" && rec.Registrant != nil && rec.Registrant.SameAsASN {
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

func (r *ServingReader) lookupASN(asn uint32) *ServingASN {
	var a ServingASN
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
		return &ServingASN{Number: asn, Type: "unknown", Role: "unknown"}
	}
	a.IsMixed = mixed != 0
	a.Country = strings.ToUpper(strings.TrimSpace(a.Country))
	a.RIR = strings.ToLower(strings.TrimSpace(a.RIR))
	return &a
}

func (r *ServingReader) lookupRegistrant(orgID uint32, asn *ServingASN) *ServingRegistrant {
	var reg ServingRegistrant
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

func readServingMeta(db *sql.DB, fileHash string) (ServingMeta, error) {
	rows, err := db.Query(`SELECT key, value FROM ip_intel_meta`)
	if err != nil {
		return ServingMeta{}, fmt.Errorf("read ip_intel_meta: %w", err)
	}
	defer rows.Close()

	kv := make(map[string]string)
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err == nil {
			kv[k] = strings.TrimSpace(v)
		}
	}

	if kv["schema_version"] != expectedServingSchemaVersion {
		return ServingMeta{}, fmt.Errorf("%w: got %q, want %q", ErrServingSchemaMismatch, kv["schema_version"], expectedServingSchemaVersion)
	}

	meta := ServingMeta{
		SchemaVersion: 5,
		SHA256:        fileHash,
	}
	meta.BuiltAt, _ = strconv.ParseInt(kv["built_at"], 10, 64)
	meta.L1RangeCount, _ = strconv.ParseInt(kv["l1_range_count"], 10, 64)
	meta.L2OverlayCount, _ = strconv.ParseInt(kv["l2_overlay_count"], 10, 64)
	meta.ASNDictCount, _ = strconv.ParseInt(kv["asn_dict_count"], 10, 64)
	meta.OrgDictCount, _ = strconv.ParseInt(kv["org_dict_count"], 10, 64)
	return meta, nil
}

func hashFileSHA256(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func isServingPublicAddr(addr netip.Addr) bool {
	if !addr.IsValid() || !addr.IsGlobalUnicast() || addr.IsPrivate() || addr.IsLoopback() || addr.IsLinkLocalUnicast() || addr.IsMulticast() || addr.IsUnspecified() {
		return false
	}
	if addr.Is4() {
		b := addr.As4()
		switch {
		case b[0] == 0: // 0.0.0.0/8
			return false
		case b[0] == 100 && b[1] >= 64 && b[1] <= 127: // 100.64.0.0/10 CGNAT
			return false
		case b[0] == 192 && b[1] == 0 && b[2] == 0: // 192.0.0.0/24
			return false
		case b[0] == 192 && b[1] == 0 && b[2] == 2: // TEST-NET-1
			return false
		case b[0] == 198 && (b[1] == 18 || b[1] == 19): // Benchmarking
			return false
		case b[0] == 198 && b[1] == 51 && b[2] == 100: // TEST-NET-2
			return false
		case b[0] == 203 && b[1] == 0 && b[2] == 113: // TEST-NET-3
			return false
		case b[0] >= 240: // Reserved / Broadcast
			return false
		}
		return true
	}
	b := addr.As16()
	// 2001:db8::/32 documentation
	if b[0] == 0x20 && b[1] == 0x01 && b[2] == 0x0d && b[3] == 0xb8 {
		return false
	}
	// 100::/64 discard
	if b[0] == 0x01 && b[1] == 0x00 && b[2] == 0 && b[3] == 0 && b[4] == 0 && b[5] == 0 && b[6] == 0 && b[7] == 0 {
		return false
	}
	return true
}

func addrToBlob(a netip.Addr) ([]byte, uint8) {
	if a.Is4() {
		b4 := a.As4()
		return b4[:], 4
	}
	b16 := a.As16()
	return b16[:], 6
}

func blobToAddr(b []byte) (netip.Addr, bool) {
	if len(b) != 4 && len(b) != 16 {
		return netip.Addr{}, false
	}
	return netip.AddrFromSlice(b)
}

func formatRangeOrCIDR(start, end netip.Addr) string {
	if !start.IsValid() || !end.IsValid() || start.Is4() != end.Is4() {
		return ""
	}
	if start == end {
		if start.Is4() {
			return start.String() + "/32"
		}
		return start.String() + "/128"
	}
	if start.Is4() {
		s4 := start.As4()
		e4 := end.As4()
		sv := binary.BigEndian.Uint32(s4[:])
		ev := binary.BigEndian.Uint32(e4[:])
		if ev < sv {
			return start.String()
		}
		diff := ev - sv
		if (diff&(diff+1)) == 0 && (sv&diff) == 0 {
			prefixLen := 32 - bits.OnesCount32(diff)
			return fmt.Sprintf("%s/%d", start.String(), prefixLen)
		}
		return fmt.Sprintf("%s - %s", start.String(), end.String())
	}

	s16 := start.As16()
	e16 := end.As16()
	sHi := binary.BigEndian.Uint64(s16[0:8])
	sLo := binary.BigEndian.Uint64(s16[8:16])
	eHi := binary.BigEndian.Uint64(e16[0:8])
	eLo := binary.BigEndian.Uint64(e16[8:16])
	if eHi < sHi || (eHi == sHi && eLo < sLo) {
		return start.String()
	}

	dLo, borrow := bits.Sub64(eLo, sLo, 0)
	dHi, _ := bits.Sub64(eHi, sHi, borrow)

	// Check if (dHi, dLo) is all-1s suffix (i.e. (d + 1) is exact power of 2) and aligned with start
	if isUint128Mask(dHi, dLo) && (sHi&dHi) == 0 && (sLo&dLo) == 0 {
		ones := bits.OnesCount64(dHi) + bits.OnesCount64(dLo)
		return fmt.Sprintf("%s/%d", start.String(), 128-ones)
	}
	return fmt.Sprintf("%s - %s", start.String(), end.String())
}

func isUint128Mask(hi, lo uint64) bool {
	if hi == 0 {
		return (lo & (lo + 1)) == 0
	}
	return lo == ^uint64(0) && (hi&(hi+1)) == 0
}

func decodeServingUsage(c uint8) string {
	switch c {
	case servingNetUsageResidential:
		return "residential"
	case servingNetUsageBusiness:
		return "business"
	case servingNetUsageEducation:
		return "education"
	case servingNetUsageGovernment:
		return "government"
	case servingNetUsageHosting:
		return "hosting"
	case servingNetUsageTraveler:
		return "traveler"
	case servingNetUsageCellular:
		return "cellular"
	default:
		return "unknown"
	}
}

func decodeServingAccess(c uint8) string {
	switch c {
	case servingAccessFixed:
		return "fixed"
	case servingAccessMobile:
		return "mobile"
	case servingAccessSatellite:
		return "satellite"
	case servingAccessDialup:
		return "dialup"
	default:
		return "unknown"
	}
}

func decodeServingRIR(c uint8) string {
	switch c {
	case servingRIRARIN:
		return "arin"
	case servingRIRRIPE:
		return "ripencc"
	case servingRIRAPNIC:
		return "apnic"
	case servingRIRLACNIC:
		return "lacnic"
	case servingRIRAFRINIC:
		return "afrinic"
	default:
		return ""
	}
}

func decodeServingSideTags(mask uint8) []string {
	var out []string
	if (mask & servingSideTagICloudRelay) != 0 {
		out = append(out, "icloud_private_relay")
	}
	if (mask & servingSideTagWARP) != 0 {
		out = append(out, "warp")
	}
	if (mask & servingSideTagCDN) != 0 {
		out = append(out, "cdn")
	}
	if (mask & servingSideTagDualISP) != 0 {
		out = append(out, "dual_isp")
	}
	if (mask & servingSideTagSingleISP) != 0 {
		out = append(out, "single_isp")
	}
	return out
}

func decodeServingPrivacy(mask int, providerKey string) ServingPrivacy {
	var p ServingPrivacy
	setTrue := func(dst **bool) {
		v := true
		*dst = &v
	}
	if (mask & servingTraitVPN) != 0 {
		setTrue(&p.IsVPN)
	}
	if (mask & servingTraitPublicProxy) != 0 {
		setTrue(&p.IsProxy)
	}
	if (mask & servingTraitResidentialProxy) != 0 {
		setTrue(&p.IsResidentialProxy)
	}
	if (mask & servingTraitTorExit) != 0 {
		setTrue(&p.IsTor)
		setTrue(&p.IsTorExit)
	}
	if (mask & (servingTraitPrivacyRelay | servingTraitWARP | servingTraitEnterpriseGateway)) != 0 {
		setTrue(&p.IsRelay)
		if providerKey != "" {
			s := providerKey
			p.Service = &s
		}
	}
	return p
}

func hasString(list []string, target string) bool {
	for _, s := range list {
		if s == target {
			return true
		}
	}
	return false
}
