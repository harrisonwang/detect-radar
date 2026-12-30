package ipintel

import (
	"detect-radar/internal/netcatalog"
	"detect-radar/internal/util"
	"strings"

	"detect-radar/internal/i18n"
	"detect-radar/internal/model"
)

func translateCNProvinceEN(province string) string {
	if cat := netcatalog.DefaultCatalog(); cat != nil {
		return cat.TranslateProvinceEN(province)
	}
	if !util.ContainsCJK(province) {
		return strings.TrimSpace(province)
	}
	return ""
}

func translateCNCityEN(city string) string {
	if cat := netcatalog.DefaultCatalog(); cat != nil {
		return cat.TranslateCityEN(city)
	}
	if !util.ContainsCJK(city) {
		return strings.TrimSpace(city)
	}
	return ""
}

func translateCNISPEN(isp string) string {
	if cat := netcatalog.DefaultCatalog(); cat != nil {
		return cat.TranslateISPEN(isp)
	}
	if !util.ContainsCJK(isp) {
		return strings.TrimSpace(isp)
	}
	return ""
}

func ProjectIPIntel(intel *model.IPIntel, lang string) *model.IPIntel {
	if intel == nil {
		return nil
	}
	cp := intel.Clone()

	if !i18n.IsChinese(lang) {
		if cp.GeoEN != nil {
			if cp.GeoEN.CountryName != "" {
				cp.CountryName = cp.GeoEN.CountryName
			}
			if cp.GeoEN.Region != "" {
				cp.Region = cp.GeoEN.Region
			}
			if cp.GeoEN.City != "" {
				cp.City = cp.GeoEN.City
			}
			if cp.GeoEN.ISP != "" {
				cp.ISP = cp.GeoEN.ISP
			}
		}
		if util.ContainsCJK(cp.CountryName) {
			switch strings.ToUpper(cp.Country) {
			case "CN":
				cp.CountryName = "China"
			case "HK":
				cp.CountryName = "Hong Kong"
			case "MO":
				cp.CountryName = "Macao"
			case "TW":
				cp.CountryName = "Taiwan"
			default:
				cp.CountryName = cp.Country
			}
		}
		if util.ContainsCJK(cp.Region) {
			cp.Region = translateCNProvinceEN(cp.Region)
		}
		if util.ContainsCJK(cp.City) {
			cp.City = translateCNCityEN(cp.City)
		}
		if cat := netcatalog.DefaultCatalog(); cat != nil {
			cp.ISP = cat.NormalizeIntelISP(cp.ISP, cp.Org, cp.ASN, "en")
		} else if util.ContainsCJK(cp.ISP) {
			if !util.ContainsCJK(cp.Org) && cp.Org != "" {
				cp.ISP = cp.Org
			} else {
				cp.ISP = ""
			}
		}
	} else {
		if cp.GeoZH != nil {
			if cp.GeoZH.CountryName != "" {
				cp.CountryName = cp.GeoZH.CountryName
			}
			if cp.GeoZH.Region != "" {
				cp.Region = cp.GeoZH.Region
			}
			if cp.GeoZH.City != "" {
				cp.City = cp.GeoZH.City
			}
			if cp.GeoZH.ISP != "" {
				cp.ISP = cp.GeoZH.ISP
			}
		}
		if cat := netcatalog.DefaultCatalog(); cat != nil {
			cp.ISP = cat.NormalizeIntelISP(cp.ISP, cp.Org, cp.ASN, "zh")
		}
	}

	cp.GeoZH = nil
	cp.GeoEN = nil
	return cp
}

func ProjectISP(isp, lang string) string {
	s := strings.TrimSpace(isp)
	if s == "" || i18n.IsChinese(lang) {
		return s
	}
	if mapped := translateCNISPEN(s); mapped != "" {
		return mapped
	}
	if util.ContainsCJK(s) {
		return ""
	}
	return s
}

func ProjectScanResponse(resp *model.ScanResponse, lang string) *model.ScanResponse {
	if resp == nil {
		return nil
	}
	lang = i18n.Match(lang)
	cp := *resp
	cp.ServerData.IPIntel = ProjectIPIntel(resp.ServerData.IPIntel, lang)

	if cp.Analysis.Fingerprint.WebGL.MismatchCode != "" {
		key := "scan.webgl." + cp.Analysis.Fingerprint.WebGL.MismatchCode
		if i18n.Has(lang, key) {
			cp.Analysis.Fingerprint.WebGL.MismatchReason = i18n.T(lang, key)
		}
	}

	if len(resp.Analysis.Automation.AutomationTraces) > 0 || len(resp.Analysis.Automation.HookedMethods) > 0 {
		traces := make([]string, 0, len(resp.Analysis.Automation.AutomationTraces)+1)
		if resp.Analysis.Automation.WebdriverDetected {
			traces = append(traces, "navigator.webdriver=true")
		}
		if len(resp.Analysis.Automation.HookedMethods) > 0 {
			traces = append(traces, i18n.T(lang, "scan.automation.hooked", "methods", strings.Join(resp.Analysis.Automation.HookedMethods, ",")))
		}
		for _, t := range resp.Analysis.Automation.AutomationTraces {
			if t == "navigator.webdriver=true" || util.ContainsCJK(t) {
				continue
			}
			traces = append(traces, t)
		}
		cp.Analysis.Automation.AutomationTraces = traces
	}

	if i18n.IsChinese(lang) {
		if cat := netcatalog.DefaultCatalog(); cat != nil {
			if cp.Analysis.Privacy.DNS.ISP != "" {
				if localized := cat.LocalizeNetwork(cp.Analysis.Privacy.DNS.ISP, "", "zh"); localized != "" {
					cp.Analysis.Privacy.DNS.ISP = localized
				}
			}
			if cp.Analysis.Privacy.DNS.Assessment != nil && len(cp.Analysis.Privacy.DNS.Assessment.Networks) > 0 {
				assessmentCopy := *cp.Analysis.Privacy.DNS.Assessment
				nets := make([]string, len(assessmentCopy.Networks))
				for i, name := range assessmentCopy.Networks {
					if localized := cat.LocalizeNetwork(name, "", "zh"); localized != "" {
						nets[i] = localized
					} else {
						nets[i] = name
					}
				}
				assessmentCopy.Networks = nets
				cp.Analysis.Privacy.DNS.Assessment = &assessmentCopy
			}
		}
		return &cp
	}

	if cp.Analysis.Privacy.DNS.ISP != "" {
		if mapped := ProjectISP(cp.Analysis.Privacy.DNS.ISP, lang); mapped != "" {
			cp.Analysis.Privacy.DNS.ISP = mapped
		} else if util.ContainsCJK(cp.Analysis.Privacy.DNS.ISP) {
			cp.Analysis.Privacy.DNS.ISP = ""
		}
	}
	if cp.Analysis.Privacy.DNS.Assessment != nil {
		assessmentCopy := *cp.Analysis.Privacy.DNS.Assessment
		if len(assessmentCopy.Networks) > 0 {
			nets := make([]string, 0, len(assessmentCopy.Networks))
			for _, name := range assessmentCopy.Networks {
				if mapped := ProjectISP(name, lang); mapped != "" {
					nets = append(nets, mapped)
				} else if !util.ContainsCJK(name) {
					nets = append(nets, name)
				}
			}
			assessmentCopy.Networks = nets
		}
		cp.Analysis.Privacy.DNS.Assessment = &assessmentCopy
	}

	return &cp
}
