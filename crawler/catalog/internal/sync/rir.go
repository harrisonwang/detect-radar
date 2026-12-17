package sync

import (
	"bufio"
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"log"
	"math"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"time"
)

type RIRSource struct {
	Name         string
	URL          string
	FallbackURLs []string
}

var DefaultRIRSources = []RIRSource{
	{
		Name:         "arin",
		URL:          "https://ftp.arin.net/pub/stats/arin/delegated-arin-extended-latest",
		FallbackURLs: []string{"https://ftp.ripe.net/pub/stats/arin/delegated-arin-extended-latest"},
	},
	{
		Name:         "ripencc",
		URL:          "https://ftp.ripe.net/pub/stats/ripencc/delegated-ripencc-extended-latest",
		FallbackURLs: []string{"https://ftp.apnic.net/stats/ripe-ncc/delegated-ripencc-extended-latest"},
	},
	{
		Name:         "apnic",
		URL:          "https://ftp.apnic.net/stats/apnic/delegated-apnic-extended-latest",
		FallbackURLs: []string{"https://ftp.ripe.net/pub/stats/apnic/delegated-apnic-extended-latest"},
	},
	{
		Name:         "lacnic",
		URL:          "https://ftp.lacnic.net/pub/stats/lacnic/delegated-lacnic-extended-latest",
		FallbackURLs: []string{"https://ftp.ripe.net/pub/stats/lacnic/delegated-lacnic-extended-latest"},
	},
	{
		Name: "afrinic",
		URL:  "https://ftp.afrinic.net/pub/stats/afrinic/delegated-afrinic-extended-latest",
		FallbackURLs: []string{
			"https://ftp.ripe.net/pub/stats/afrinic/delegated-afrinic-extended-latest",
			"https://ftp.apnic.net/stats/afrinic/delegated-afrinic-extended-latest",
		},
	},
}

type RIRIPRangeRow struct {
	IPVersion  int
	IPStart    []byte
	IPEnd      []byte
	RIR        string
	RegCountry string
}

type RIRASNRangeRow struct {
	ASNStart   uint64
	ASNEnd     uint64
	RIR        string
	ASNCountry string
}

type RIRDelegatedData struct {
	IPRanges  []RIRIPRangeRow
	ASNRanges []RIRASNRangeRow
}

func ParseRIRDelegated(data []byte, fallbackRIR string) (*RIRDelegatedData, error) {
	out := &RIRDelegatedData{}
	scanner := bufio.NewScanner(bytes.NewReader(data))
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)

	fallback := strings.ToLower(strings.TrimSpace(fallbackRIR))
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		parts := strings.Split(line, "|")
		if len(parts) < 7 {
			continue
		}

		rir := strings.ToLower(strings.TrimSpace(parts[0]))
		if rir == "" || rir == "2" || rir == "2.3" {
			continue
		}
		if _, err := strconv.ParseFloat(rir, 64); err == nil {
			continue
		}
		if fallback != "" && rir != fallback {
			rir = fallback
		}

		cc := strings.ToUpper(strings.TrimSpace(parts[1]))
		if cc == "*" {
			cc = ""
		}

		recType := strings.ToLower(strings.TrimSpace(parts[2]))
		startStr := strings.TrimSpace(parts[3])
		valStr := strings.TrimSpace(parts[4])
		status := strings.ToLower(strings.TrimSpace(parts[6]))

		if status != "allocated" && status != "assigned" {
			continue
		}

		switch recType {
		case "ipv4":
			startBytes, endBytes, ok := parseRIRIPv4Range(startStr, valStr)
			if !ok {
				continue
			}
			out.IPRanges = append(out.IPRanges, RIRIPRangeRow{
				IPVersion:  4,
				IPStart:    startBytes,
				IPEnd:      endBytes,
				RIR:        rir,
				RegCountry: cc,
			})
		case "ipv6":
			startBytes, endBytes, ok := parseRIRIPv6Range(startStr, valStr)
			if !ok {
				continue
			}
			out.IPRanges = append(out.IPRanges, RIRIPRangeRow{
				IPVersion:  6,
				IPStart:    startBytes,
				IPEnd:      endBytes,
				RIR:        rir,
				RegCountry: cc,
			})
		case "asn":
			startASN, err1 := strconv.ParseUint(startStr, 10, 64)
			count, err2 := strconv.ParseUint(valStr, 10, 64)
			if err1 != nil || err2 != nil || startASN == 0 || count == 0 {
				continue
			}
			if startASN > math.MaxUint64-count+1 {
				continue
			}
			out.ASNRanges = append(out.ASNRanges, RIRASNRangeRow{
				ASNStart:   startASN,
				ASNEnd:     startASN + count - 1,
				RIR:        rir,
				ASNCountry: cc,
			})
		}
	}
	if err := scanner.Err(); err != nil {
		return nil, fmt.Errorf("扫描 RIR delegated 数据失败: %w", err)
	}
	return out, nil
}

func parseRIRIPv4Range(startStr, countStr string) ([]byte, []byte, bool) {
	addr, err := netip.ParseAddr(startStr)
	if err != nil || !addr.Is4() {
		return nil, nil, false
	}
	count, err := strconv.ParseUint(countStr, 10, 64)
	if err != nil || count == 0 {
		return nil, nil, false
	}
	b := addr.As4()
	startU32 := binary.BigEndian.Uint32(b[:])
	endU64 := uint64(startU32) + count - 1
	if endU64 > math.MaxUint32 {
		return nil, nil, false
	}
	startBytes := make([]byte, 4)
	endBytes := make([]byte, 4)
	copy(startBytes, b[:])
	binary.BigEndian.PutUint32(endBytes, uint32(endU64))
	return startBytes, endBytes, true
}

func parseRIRIPv6Range(startStr, prefixLenStr string) ([]byte, []byte, bool) {
	addr, err := netip.ParseAddr(startStr)
	if err != nil || !addr.Is6() {
		return nil, nil, false
	}
	bits, err := strconv.Atoi(prefixLenStr)
	if err != nil || bits < 0 || bits > 128 {
		return nil, nil, false
	}
	prefix := netip.PrefixFrom(addr, bits).Masked()
	startArr := prefix.Addr().As16()
	startBytes := make([]byte, 16)
	endBytes := make([]byte, 16)
	copy(startBytes, startArr[:])
	copy(endBytes, startArr[:])

	hostBits := 128 - bits
	for i := 15; i >= 0 && hostBits > 0; i-- {
		if hostBits >= 8 {
			endBytes[i] = 0xff
			hostBits -= 8
		} else {
			endBytes[i] |= byte((1 << hostBits) - 1)
			hostBits = 0
		}
	}
	return startBytes, endBytes, true
}

func ReplaceRIRData(db *sql.DB, rir string, parsed *RIRDelegatedData) (int, error) {
	if parsed == nil {
		return 0, nil
	}
	rir = strings.ToLower(strings.TrimSpace(rir))
	if rir == "" {
		return 0, fmt.Errorf("rir 名称不能为空")
	}

	tx, err := db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback() //nolint:errcheck

	if _, err := tx.Exec("DELETE FROM rir_ip_ranges WHERE rir = ?", rir); err != nil {
		return 0, fmt.Errorf("清理 %s 旧 IP 段失败: %w", rir, err)
	}
	if _, err := tx.Exec("DELETE FROM rir_asn_ranges WHERE rir = ?", rir); err != nil {
		return 0, fmt.Errorf("清理 %s 旧 ASN 段失败: %w", rir, err)
	}

	ipStmt, err := tx.Prepare(`
		INSERT OR REPLACE INTO rir_ip_ranges (ip_version, ip_start, ip_end, rir, reg_country)
		VALUES (?, ?, ?, ?, ?)
	`)
	if err != nil {
		return 0, err
	}
	defer ipStmt.Close()

	for _, row := range parsed.IPRanges {
		if _, err := ipStmt.Exec(row.IPVersion, row.IPStart, row.IPEnd, rir, row.RegCountry); err != nil {
			return 0, fmt.Errorf("写入 %s IP 段失败: %w", rir, err)
		}
	}

	asnStmt, err := tx.Prepare(`
		INSERT OR REPLACE INTO rir_asn_ranges (asn_start, asn_end, rir, asn_country)
		VALUES (?, ?, ?, ?)
	`)
	if err != nil {
		return 0, err
	}
	defer asnStmt.Close()

	for _, row := range parsed.ASNRanges {
		if _, err := asnStmt.Exec(row.ASNStart, row.ASNEnd, rir, row.ASNCountry); err != nil {
			return 0, fmt.Errorf("写入 %s ASN 段失败: %w", rir, err)
		}
	}

	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return len(parsed.IPRanges) + len(parsed.ASNRanges), nil
}

func SyncRIRSource(db *sql.DB, src RIRSource, full bool, userAgent string) (int, bool, error) {
	metaKey := "rir:" + src.Name
	meta, err := GetSyncMeta(db, metaKey)
	if err != nil {
		return 0, false, err
	}

	candidates := make([]string, 0, 1+len(src.FallbackURLs))
	if src.URL != "" {
		candidates = append(candidates, src.URL)
	}
	candidates = append(candidates, src.FallbackURLs...)

	var (
		resp         *HTTPResponse
		usedFallback bool
		lastErr      error
	)
	for i, targetURL := range candidates {
		headers := map[string]string{}
		if i == 0 && !full && meta.Cursor != "" {
			switch {
			case strings.HasPrefix(meta.Cursor, "etag:"):
				headers["If-None-Match"] = strings.TrimPrefix(meta.Cursor, "etag:")
			case strings.HasPrefix(meta.Cursor, "lm:"):
				headers["If-Modified-Since"] = strings.TrimPrefix(meta.Cursor, "lm:")
			}
		}
		if userAgent != "" {
			headers["User-Agent"] = userAgent
		}

		res, fetchErr := Fetch(targetURL, 90*time.Second, headers)
		if fetchErr == nil {
			resp = res
			usedFallback = i > 0
			if usedFallback {
				log.Printf("[rir:%s] 主源失败，已回退至镜像 %s", src.Name, targetURL)
			}
			break
		}
		lastErr = fetchErr
		if i < len(candidates)-1 {
			log.Printf("[rir:%s] 源 %s 拉取失败（%v），尝试备用镜像...", src.Name, targetURL, fetchErr)
		}
	}
	if resp == nil {
		return 0, false, lastErr
	}
	if resp.StatusCode == http.StatusNotModified {
		return 0, true, nil
	}

	sum := sha256.Sum256(resp.Body)
	bodyCursor := "sha256:" + hex.EncodeToString(sum[:])
	nextCursor := bodyCursor
	if !usedFallback {
		if etag := strings.TrimSpace(resp.Headers.Get("ETag")); etag != "" {
			nextCursor = "etag:" + etag
		} else if lm := strings.TrimSpace(resp.Headers.Get("Last-Modified")); lm != "" {
			nextCursor = "lm:" + lm
		}
	}

	if !full && meta.Cursor == nextCursor && meta.RowCount > 0 {
		return 0, true, nil
	}

	parsed, err := ParseRIRDelegated(resp.Body, src.Name)
	if err != nil {
		return 0, false, err
	}
	if len(parsed.IPRanges) == 0 {
		return 0, false, fmt.Errorf("RIR %s 解析到 0 条 IP 段", src.Name)
	}

	written, err := ReplaceRIRData(db, src.Name, parsed)
	if err != nil {
		return 0, false, err
	}
	if err := SetSyncMeta(db, metaKey, nextCursor, int64(written)); err != nil {
		return written, false, err
	}
	return written, false, nil
}

func SyncAllRIRs(db *sql.DB, sources []RIRSource, full bool, userAgent string) (changed int, failed int) {
	if len(sources) == 0 {
		sources = DefaultRIRSources
	}
	for _, src := range sources {
		n, notModified, err := SyncRIRSource(db, src, full, userAgent)
		if err != nil {
			log.Printf("[rir:%s] 同步失败: %v", src.Name, err)
			failed++
			continue
		}
		if notModified {
			log.Printf("[rir:%s] 无变更（Not Modified）", src.Name)
			continue
		}
		log.Printf("[rir:%s] 已同步 %d 条记录", src.Name, n)
		changed += n
	}
	return changed, failed
}
