package builder

import (
	"bufio"
	"compress/gzip"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const (
	APNICBaseURL      = "https://ftp.apnic.net/apnic/whois"
	APNICAutNumFile   = "apnic.db.aut-num.gz"
	APNICInet6NumFile = "apnic.db.inet6num.gz"
	APNICRoute6File   = "apnic.db.route6.gz"
)

type ASNMeta struct {
	ASN      uint32
	Province string
	ISP      string
	ASName   string
}

type APNICPrefixRule struct {
	Prefix      netip.Prefix
	Province    string
	ISP         string
	NetworkType string
	Source      string
}

type APNICData struct {
	ASNProvinces map[uint32]ASNMeta
	V6Rules      []APNICPrefixRule
}

func EnsureAPNICFiles(ctx context.Context, dir string, fetch bool, userAgent string) (autNumPath, inet6Path, route6Path string, err error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", "", "", fmt.Errorf("create apnic dir: %w", err)
	}
	files := []string{APNICAutNumFile, APNICInet6NumFile, APNICRoute6File}
	paths := make([]string, len(files))
	client := &http.Client{Timeout: 3 * time.Minute}
	if userAgent == "" {
		userAgent = "DetectRadar-CNGeoBuilder/1.0"
	}

	for i, name := range files {
		dest := filepath.Join(dir, name)
		paths[i] = dest
		if !fetch {
			if st, statErr := os.Stat(dest); statErr == nil && st.Size() > 0 {
				continue
			}
		}
		if dlErr := downloadFile(ctx, client, APNICBaseURL+"/"+name, dest, userAgent); dlErr != nil {
			if st, statErr := os.Stat(dest); statErr == nil && st.Size() > 0 {
				continue
			}
			return "", "", "", fmt.Errorf("download %s: %w", name, dlErr)
		}
	}
	return paths[0], paths[1], paths[2], nil
}

func downloadFile(ctx context.Context, client *http.Client, url, dest, userAgent string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", userAgent)
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("HTTP %d from %s", resp.StatusCode, url)
	}
	tmp := dest + ".tmp"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		return err
	}
	if _, err := io.Copy(f, resp.Body); err != nil {
		f.Close()
		os.Remove(tmp)
		return err
	}
	if err := f.Close(); err != nil {
		os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, dest)
}

func LoadAPNIC(autNumPath, inet6Path, route6Path string) (*APNICData, error) {
	data := &APNICData{
		ASNProvinces: make(map[uint32]ASNMeta),
	}
	if autNumPath != "" {
		if err := parseAutNumFile(autNumPath, data.ASNProvinces); err != nil {
			return nil, fmt.Errorf("parse aut-num: %w", err)
		}
	}
	if inet6Path != "" {
		if err := parseInet6NumFile(inet6Path, &data.V6Rules); err != nil {
			return nil, fmt.Errorf("parse inet6num: %w", err)
		}
	}
	if route6Path != "" {
		if err := parseRoute6File(route6Path, data.ASNProvinces, &data.V6Rules); err != nil {
			return nil, fmt.Errorf("parse route6: %w", err)
		}
	}
	return data, nil
}

func openMaybeGzip(path string) (io.ReadCloser, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	if strings.HasSuffix(strings.ToLower(path), ".gz") {
		gz, err := gzip.NewReader(f)
		if err != nil {
			f.Close()
			return nil, err
		}
		return &gzipReadCloser{Reader: gz, file: f}, nil
	}
	return f, nil
}

type gzipReadCloser struct {
	*gzip.Reader
	file *os.File
}

func (g *gzipReadCloser) Close() error {
	err1 := g.Reader.Close()
	err2 := g.file.Close()
	if err1 != nil {
		return err1
	}
	return err2
}

func streamRPSL(path, keyAttr string, fn func(obj map[string][]string)) error {
	rc, err := openMaybeGzip(path)
	if err != nil {
		return err
	}
	defer rc.Close()

	sc := bufio.NewScanner(rc)
	sc.Buffer(make([]byte, 64*1024), 4*1024*1024)

	cur := make(map[string][]string)
	lastKey := ""
	flush := func() {
		if len(cur[keyAttr]) > 0 {
			fn(cur)
		}
		cur = make(map[string][]string)
		lastKey = ""
	}

	for sc.Scan() {
		line := sc.Text()
		if line == "" {
			flush()
			continue
		}
		if line[0] == '#' || line[0] == '%' {
			continue
		}
		if (line[0] == ' ' || line[0] == '\t' || line[0] == '+') && lastKey != "" {
			vals := cur[lastKey]
			if len(vals) > 0 {
				vals[len(vals)-1] += " " + strings.TrimSpace(line)
			}
			continue
		}
		if idx := strings.IndexByte(line, ':'); idx > 0 {
			k := strings.ToLower(strings.TrimSpace(line[:idx]))
			v := strings.TrimSpace(line[idx+1:])
			cur[k] = append(cur[k], v)
			lastKey = k
		}
	}
	flush()
	return sc.Err()
}

func hasCountryCN(obj map[string][]string) bool {
	for _, c := range obj["country"] {
		if strings.EqualFold(strings.TrimSpace(c), "CN") {
			return true
		}
	}
	return false
}

func parseASNNumber(raw string) uint32 {
	s := strings.TrimSpace(strings.ToUpper(raw))
	s = strings.TrimPrefix(s, "AS")
	n, err := strconv.ParseUint(s, 10, 32)
	if err != nil {
		return 0
	}
	return uint32(n)
}

func parseAutNumFile(path string, out map[uint32]ASNMeta) error {
	return streamRPSL(path, "aut-num", func(obj map[string][]string) {
		if !hasCountryCN(obj) {
			return
		}
		asn := parseASNNumber(obj["aut-num"][0])
		if asn == 0 || IsMultiProvinceASN(asn) {
			return
		}
		asName := strings.Join(obj["as-name"], " ")
		descr := obj["descr"]
		prov := DetectStrictProvince(asName, descr)
		if prov == "" {
			return
		}
		isp := DetectCarrierISP(asName + " " + strings.Join(descr, " "))
		out[asn] = ASNMeta{
			ASN:      asn,
			Province: prov,
			ISP:      isp,
			ASName:   asName,
		}
	})
}

func parseInet6NumFile(path string, out *[]APNICPrefixRule) error {
	return streamRPSL(path, "inet6num", func(obj map[string][]string) {
		if !hasCountryCN(obj) {
			return
		}
		rawPrefix := strings.TrimSpace(obj["inet6num"][0])
		if strings.Contains(rawPrefix, "-") {
			return
		}
		pfx, err := netip.ParsePrefix(rawPrefix)
		if err != nil || !pfx.Addr().Is6() {
			return
		}
		netname := strings.Join(obj["netname"], " ")
		descr := obj["descr"]
		prov := DetectStrictProvince(netname, descr)
		full := strings.ToLower(netname + " " + strings.Join(descr, " "))
		ntype := ""
		switch {
		case strings.Contains(full, "address for mobile") || strings.Contains(full, "lte") || strings.Contains(full, "wireless"):
			ntype = "mobile"
		case strings.Contains(full, "broadband"):
			ntype = "broadband"
		case strings.Contains(full, "cernet") || strings.Contains(full, "university") || strings.Contains(full, "education"):
			ntype = "education"
		case strings.Contains(full, "idc") || strings.Contains(full, "cloud") || strings.Contains(full, "datacenter"):
			ntype = "idc"
		}
		if prov == "" && ntype == "" {
			return
		}
		isp := DetectCarrierISP(netname + " " + strings.Join(descr, " "))
		*out = append(*out, APNICPrefixRule{
			Prefix:      pfx.Masked(),
			Province:    prov,
			ISP:         isp,
			NetworkType: ntype,
			Source:      "apnic_inet6num",
		})
	})
}

var cnIPv6Roots = []netip.Prefix{
	netip.MustParsePrefix("240e::/18"),
	netip.MustParsePrefix("2409:8000::/20"),
	netip.MustParsePrefix("2408:8000::/20"),
	netip.MustParsePrefix("240a:4000::/21"),
	netip.MustParsePrefix("240c::/28"),
	netip.MustParsePrefix("2001:da8::/32"),
	netip.MustParsePrefix("2001:250::/32"),
}

func isCNIPv6Root(addr netip.Addr) bool {
	for _, r := range cnIPv6Roots {
		if r.Contains(addr) {
			return true
		}
	}
	return false
}

func parseRoute6File(path string, asnProv map[uint32]ASNMeta, out *[]APNICPrefixRule) error {
	return streamRPSL(path, "route6", func(obj map[string][]string) {
		pfx, err := netip.ParsePrefix(strings.TrimSpace(obj["route6"][0]))
		if err != nil || !pfx.Addr().Is6() {
			return
		}
		var origin uint32
		if len(obj["origin"]) > 0 {
			origin = parseASNNumber(obj["origin"][0])
		}
		meta, hasMeta := asnProv[origin]
		if !isCNIPv6Root(pfx.Addr()) && !hasMeta {
			return
		}
		descr := obj["descr"]
		prov := DetectStrictProvince("", descr)
		isp := DetectCarrierISP(strings.Join(descr, " "))
		if prov == "" && hasMeta {
			prov = meta.Province
		}
		if isp == "" && hasMeta {
			isp = meta.ISP
		}
		if prov == "" {
			return
		}
		*out = append(*out, APNICPrefixRule{
			Prefix:   pfx.Masked(),
			Province: prov,
			ISP:      isp,
			Source:   "apnic_route6",
		})
	})
}
