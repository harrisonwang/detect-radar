package crawler

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"math/bits"
	"net/netip"
	"sort"
	"strings"
)

func parseCollapsedGeofeedCSV(body []byte, provider, service string, exclude []netip.Prefix) ([]Range, error) {
	var v4 []interval4
	var v6 []interval6
	scanner := bufio.NewScanner(bytes.NewReader(body))

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}

		parts := strings.Split(line, ",")
		cidr := strings.TrimSpace(parts[0])
		if cidr == "" || !strings.Contains(cidr, "/") {
			continue
		}

		p, err := netip.ParsePrefix(cidr)
		if err != nil {
			continue
		}
		p = p.Masked()

		excluded := false
		for _, ex := range exclude {
			if ex.Overlaps(p) {
				excluded = true
				break
			}
		}
		if excluded {
			continue
		}

		addr := p.Addr()
		if addr.Is4() {
			s := binary.BigEndian.Uint32(addr.AsSlice())
			hostBits := uint(32 - p.Bits())
			var mask uint32
			if hostBits == 32 {
				mask = ^uint32(0)
			} else if hostBits > 0 {
				mask = (uint32(1) << hostBits) - 1
			}
			v4 = append(v4, interval4{start: s, end: s | mask})
		} else if addr.Is6() {
			b := addr.As16()
			s := u128{
				hi: binary.BigEndian.Uint64(b[0:8]),
				lo: binary.BigEndian.Uint64(b[8:16]),
			}
			e := u128OrHostMask(s, uint(128-p.Bits()))
			v6 = append(v6, interval6{start: s, end: e})
		}
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}

	collapsed4 := collapseIntervals4(v4)
	collapsed6 := collapseIntervals6(v6)

	ranges := make([]Range, 0, len(collapsed4)+len(collapsed6))
	for _, p := range collapsed4 {
		r, err := createRange(provider, p.String(), "", service)
		if err == nil {
			ranges = append(ranges, *r)
		}
	}
	for _, p := range collapsed6 {
		r, err := createRange(provider, p.String(), "", service)
		if err == nil {
			ranges = append(ranges, *r)
		}
	}
	return ranges, nil
}

type interval4 struct {
	start, end uint32
}

func collapseIntervals4(in []interval4) []netip.Prefix {
	if len(in) == 0 {
		return nil
	}
	sort.Slice(in, func(i, j int) bool {
		if in[i].start != in[j].start {
			return in[i].start < in[j].start
		}
		return in[i].end > in[j].end
	})

	merged := make([]interval4, 0, len(in)/4+1)
	cur := in[0]
	for _, nxt := range in[1:] {
		if nxt.start <= cur.end || (cur.end < ^uint32(0) && nxt.start == cur.end+1) {
			if nxt.end > cur.end {
				cur.end = nxt.end
			}
		} else {
			merged = append(merged, cur)
			cur = nxt
		}
	}
	merged = append(merged, cur)

	var out []netip.Prefix
	for _, iv := range merged {
		s := iv.start
		for {
			maxAlign := 32
			if s != 0 {
				maxAlign = bits.TrailingZeros32(s)
			}
			rem := uint64(iv.end) - uint64(s) + 1
			maxSpan := 63 - bits.LeadingZeros64(rem)
			hostBits := maxAlign
			if maxSpan < hostBits {
				hostBits = maxSpan
			}
			var buf [4]byte
			binary.BigEndian.PutUint32(buf[:], s)
			out = append(out, netip.PrefixFrom(netip.AddrFrom4(buf), 32-hostBits))
			if hostBits == 32 {
				break
			}
			step := uint64(1) << uint(hostBits)
			if uint64(s)+step > uint64(iv.end) {
				break
			}
			s = uint32(uint64(s) + step)
		}
	}
	return out
}

type u128 struct {
	hi, lo uint64
}

func u128Cmp(a, b u128) int {
	if a.hi < b.hi {
		return -1
	}
	if a.hi > b.hi {
		return 1
	}
	if a.lo < b.lo {
		return -1
	}
	if a.lo > b.lo {
		return 1
	}
	return 0
}

func u128IsMax(a u128) bool {
	return a.hi == ^uint64(0) && a.lo == ^uint64(0)
}

func u128Inc(a u128) u128 {
	lo, carry := bits.Add64(a.lo, 1, 0)
	return u128{hi: a.hi + carry, lo: lo}
}

func u128Sub(a, b u128) u128 {
	lo, borrow := bits.Sub64(a.lo, b.lo, 0)
	return u128{hi: a.hi - b.hi - borrow, lo: lo}
}

func u128OrHostMask(a u128, hostBits uint) u128 {
	if hostBits == 0 {
		return a
	}
	if hostBits >= 128 {
		return u128{hi: ^uint64(0), lo: ^uint64(0)}
	}
	if hostBits >= 64 {
		hiMask := (uint64(1) << (hostBits - 64)) - 1
		return u128{hi: a.hi | hiMask, lo: ^uint64(0)}
	}
	loMask := (uint64(1) << hostBits) - 1
	return u128{hi: a.hi, lo: a.lo | loMask}
}

func u128TrailingZeros(a u128) int {
	if a.lo != 0 {
		return bits.TrailingZeros64(a.lo)
	}
	if a.hi != 0 {
		return 64 + bits.TrailingZeros64(a.hi)
	}
	return 128
}

func u128BitLen(a u128) int {
	if a.hi != 0 {
		return 64 + bits.Len64(a.hi)
	}
	return bits.Len64(a.lo)
}

func u128AddPow2(a u128, exp uint) (u128, bool) {
	if exp >= 128 {
		return u128{}, true
	}
	if exp >= 64 {
		hi, carry := bits.Add64(a.hi, uint64(1)<<(exp-64), 0)
		return u128{hi: hi, lo: a.lo}, carry != 0
	}
	lo, carry := bits.Add64(a.lo, uint64(1)<<exp, 0)
	hi, hiCarry := bits.Add64(a.hi, 0, carry)
	return u128{hi: hi, lo: lo}, hiCarry != 0
}

type interval6 struct {
	start, end u128
}

func collapseIntervals6(in []interval6) []netip.Prefix {
	if len(in) == 0 {
		return nil
	}
	sort.Slice(in, func(i, j int) bool {
		if c := u128Cmp(in[i].start, in[j].start); c != 0 {
			return c < 0
		}
		return u128Cmp(in[i].end, in[j].end) > 0
	})

	merged := make([]interval6, 0, len(in)/4+1)
	cur := in[0]
	for _, nxt := range in[1:] {
		if u128Cmp(nxt.start, cur.end) <= 0 || (!u128IsMax(cur.end) && u128Cmp(nxt.start, u128Inc(cur.end)) == 0) {
			if u128Cmp(nxt.end, cur.end) > 0 {
				cur.end = nxt.end
			}
		} else {
			merged = append(merged, cur)
			cur = nxt
		}
	}
	merged = append(merged, cur)

	var out []netip.Prefix
	for _, iv := range merged {
		s := iv.start
		for {
			maxAlign := u128TrailingZeros(s)
			diff := u128Sub(iv.end, s)
			var maxSpan int
			if u128IsMax(diff) {
				maxSpan = 128
			} else {
				rem := u128Inc(diff)
				maxSpan = u128BitLen(rem) - 1
			}
			hostBits := maxAlign
			if maxSpan < hostBits {
				hostBits = maxSpan
			}
			var buf [16]byte
			binary.BigEndian.PutUint64(buf[0:8], s.hi)
			binary.BigEndian.PutUint64(buf[8:16], s.lo)
			out = append(out, netip.PrefixFrom(netip.AddrFrom16(buf), 128-hostBits))
			if hostBits == 128 {
				break
			}
			nextS, overflow := u128AddPow2(s, uint(hostBits))
			if overflow || u128Cmp(nextS, iv.end) > 0 {
				break
			}
			s = nextS
		}
	}
	return out
}
