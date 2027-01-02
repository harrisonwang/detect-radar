package connprobe

import "fmt"

func JA4TFingerprint(window uint16, options []TCPOption) string {
	kinds := "0"
	var mss uint16
	var wscale uint8
	for i, option := range options {
		if i == 0 {
			kinds = ""
		}
		if i > 0 {
			kinds += "-"
		}
		kinds += fmt.Sprintf("%d", option.Kind)
		if option.HasMSS {
			mss = option.MSS
		}
		if option.HasWScale {
			wscale = option.WScale
		}
	}
	return fmt.Sprintf("%d_%s_%d_%d", window, kinds, mss, wscale)
}

func EstimatedMTU(mss uint16, ipVersion int) int {
	if mss == 0 {
		return 0
	}
	if ipVersion == 6 {
		return int(mss) + 60
	}
	return int(mss) + 40
}
