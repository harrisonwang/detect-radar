package ipintel

import (
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"io"
	"math/bits"
	"net/netip"
	"os"
	"strconv"
	"strings"

	"detect-radar/internal/model"
)

func readServingMeta(db *sql.DB, fileHash string) (model.ServingMeta, error) {
	rows, err := db.Query(`SELECT key, value FROM ip_intel_meta`)
	if err != nil {
		return model.ServingMeta{}, fmt.Errorf("read ip_intel_meta: %w", err)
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
		return model.ServingMeta{}, fmt.Errorf("%w: got %q, want %q", ErrServingSchemaMismatch, kv["schema_version"], expectedServingSchemaVersion)
	}

	meta := model.ServingMeta{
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

func decodeServingUsage(c uint8) model.UsageType {
	switch c {
	case servingNetUsageResidential:
		return model.UsageTypeResidential
	case servingNetUsageBusiness:
		return model.UsageTypeBusiness
	case servingNetUsageEducation:
		return model.UsageTypeEducation
	case servingNetUsageGovernment:
		return model.UsageTypeGovernment
	case servingNetUsageHosting:
		return model.UsageTypeHosting
	case servingNetUsageTraveler:
		return model.UsageTypeTraveler
	case servingNetUsageCellular:
		return model.UsageTypeCellular
	default:
		return model.UsageTypeUnknown
	}
}

func decodeServingAccess(c uint8) model.AccessType {
	switch c {
	case servingAccessFixed:
		return model.AccessFixed
	case servingAccessMobile:
		return model.AccessMobile
	case servingAccessSatellite:
		return model.AccessSatellite
	case servingAccessDialup:
		return model.AccessDialup
	default:
		return model.AccessUnknown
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

func decodeServingSideTags(mask uint8) []model.ExitSideTag {
	var out []model.ExitSideTag
	if (mask & servingSideTagICloudRelay) != 0 {
		out = append(out, model.SideTagICloudPrivateRelay)
	}
	if (mask & servingSideTagWARP) != 0 {
		out = append(out, model.SideTagWARP)
	}
	if (mask & servingSideTagCDN) != 0 {
		out = append(out, model.SideTagCDN)
	}
	if (mask & servingSideTagDualISP) != 0 {
		out = append(out, model.SideTagDualISP)
	}
	if (mask & servingSideTagSingleISP) != 0 {
		out = append(out, model.SideTagSingleISP)
	}
	return out
}

func decodeServingPrivacy(mask int, providerKey string) model.ServingPrivacy {
	var p model.ServingPrivacy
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

func hasElem[T comparable](list []T, target T) bool {
	for _, s := range list {
		if s == target {
			return true
		}
	}
	return false
}
