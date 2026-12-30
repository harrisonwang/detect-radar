package dnsassessment

import "sync/atomic"

type Exit struct {
	IP      string `json:"ip"`
	Country string `json:"country"`
	Network string `json:"network"`
	ASN     string `json:"asn,omitempty"`
	Type    string `json:"type,omitempty"`
}

type ECSSubnet struct {
	Subnet      string `json:"subnet"`
	Country     string `json:"country,omitempty"`
	ISP         string `json:"isp,omitempty"`
	ASN         string `json:"asn,omitempty"`
	NetworkType string `json:"network_type,omitempty"`
	Suspect     bool   `json:"suspect,omitempty"`
}

type Resolver struct {
	IP          string     `json:"ip"`
	Country     string     `json:"country"`
	ISP         string     `json:"isp"`
	ASN         string     `json:"asn,omitempty"`
	NetworkType string     `json:"network_type,omitempty"`
	ECS         *ECSSubnet `json:"ecs,omitempty"`
	Rounds      int        `json:"rounds,omitempty"`
	RoundIDs    []int      `json:"round_ids,omitempty"`
}

type Input struct {
	Exit           *Exit      `json:"exit"`
	Resolvers      []Resolver `json:"resolvers"`
	ObservedRounds int        `json:"observed_rounds"`
	TotalRounds    int        `json:"total_rounds"`
}

const PolicyVersion = 3

type Verdict struct {
	PolicyVersion int      `json:"policy_version"`
	State         string   `json:"state"`
	Reason        string   `json:"reason"`
	Networks      []string `json:"networks,omitempty"`
	SuspectIPs    []string `json:"suspect_ips,omitempty"`
}

type Result struct {
	Verdict   Verdict    `json:"verdict"`
	Exit      *Exit      `json:"exit"`
	Resolvers []Resolver `json:"resolvers"`
}

type CatalogEntry struct {
	Role   string
	NameEN string
	NameZH string
}

type Catalog interface {
	LookupPublicDNSIP(ip string) (CatalogEntry, bool)
	LookupASN(asn uint64) (CatalogEntry, bool)
	MatchNetworkAlias(raw string) (CatalogEntry, bool)
}

type catalogHolder struct {
	cat Catalog
}

var defaultCatalog atomic.Pointer[catalogHolder]

func SetDefaultCatalog(cat Catalog) {
	if cat == nil {
		defaultCatalog.Store(nil)
		return
	}
	defaultCatalog.Store(&catalogHolder{cat: cat})
}

func DefaultCatalog() Catalog {
	if h := defaultCatalog.Load(); h != nil {
		return h.cat
	}
	return nil
}

func assess(exit *Exit, resolvers []Resolver, observed, total int) Verdict {
	if len(resolvers) == 0 || observed == 0 {
		return Verdict{State: "unobserved", Reason: "no-samples"}
	}
	if exit == nil || exit.IP == "" || exit.Country == "" || exit.Country == "LOCAL" {
		return Verdict{State: "unknown", Reason: "missing-exit"}
	}

	exitProxyOrHosting := exit.Type == "proxy" || exit.Type == "hosting"
	var crossIPs, crossNames []string
	var bypassIPs, bypassNames []string
	var ecsCrossIPs, ecsCrossNames []string
	var ecsBypassIPs, ecsBypassNames []string
	hasSameRegionAccess := false
	allPublicOrHosting := true
	unknown := false

	for i := range resolvers {
		r := &resolvers[i]
		if r.ECS != nil && r.ECS.Subnet != "" && r.ECS.NetworkType == "access" {
			sameECSASN := exit.ASN != "" && r.ECS.ASN != "" && exit.ASN == r.ECS.ASN
			if !sameECSASN {
				if r.ECS.Country != "" && r.ECS.Country != exit.Country {
					r.ECS.Suspect = true
					ecsCrossIPs = append(ecsCrossIPs, r.IP)
					if r.ECS.ISP != "" {
						ecsCrossNames = append(ecsCrossNames, r.ECS.ISP)
					}
				} else if exitProxyOrHosting {
					r.ECS.Suspect = true
					ecsBypassIPs = append(ecsBypassIPs, r.IP)
					if r.ECS.ISP != "" {
						ecsBypassNames = append(ecsBypassNames, r.ECS.ISP)
					}
				}
			}
		}

		switch {
		case r.NetworkType == "public" && r.ISP != "":
			continue
		case r.Country == "" || r.ISP == "":
			allPublicOrHosting = false
			unknown = true
		case r.NetworkType == "access":
			allPublicOrHosting = false
			sameASN := exit.ASN != "" && r.ASN != "" && exit.ASN == r.ASN
			if sameASN {
				hasSameRegionAccess = true
				continue
			}
			if r.Country != exit.Country {
				crossIPs = append(crossIPs, r.IP)
				crossNames = append(crossNames, r.ISP)
			} else if exitProxyOrHosting {
				bypassIPs = append(bypassIPs, r.IP)
				bypassNames = append(bypassNames, r.ISP)
			} else {
				hasSameRegionAccess = true
			}
		case r.NetworkType == "hosting":
			continue
		default:
			allPublicOrHosting = false
			unknown = true
		}
	}

	if len(crossIPs) > 0 || len(bypassIPs) > 0 {
		suspectIPs := append(crossIPs, bypassIPs...)
		suspectNames := uniqueNames(append(crossNames, bypassNames...))
		reason := "proxy-isp-bypass"
		if len(crossIPs) > 0 {
			reason = "cross-region-isp"
		}
		return Verdict{State: "suspected", Reason: reason, Networks: suspectNames, SuspectIPs: suspectIPs}
	}
	if len(ecsCrossIPs) > 0 || len(ecsBypassIPs) > 0 {
		suspectIPs := append(ecsCrossIPs, ecsBypassIPs...)
		suspectNames := uniqueNames(append(ecsCrossNames, ecsBypassNames...))
		reason := "ecs-proxy-isp-bypass"
		if len(ecsCrossIPs) > 0 {
			reason = "ecs-cross-region-isp"
		}
		return Verdict{State: "suspected", Reason: reason, Networks: suspectNames, SuspectIPs: suspectIPs}
	}
	if observed < total {
		return Verdict{State: "unknown", Reason: "partial-samples"}
	}
	if unknown {
		return Verdict{State: "unknown", Reason: "unclassified-resolver"}
	}
	if hasSameRegionAccess {
		return Verdict{State: "clear", Reason: "same-isp-exit"}
	}
	if allPublicOrHosting {
		return Verdict{State: "clear", Reason: "public-or-hosting-only"}
	}
	return Verdict{State: "clear", Reason: "no-leaked-isp"}
}

func (input Input) Valid() bool {
	return input.TotalRounds >= 1 && input.TotalRounds <= 3 &&
		input.ObservedRounds >= 0 && input.ObservedRounds <= input.TotalRounds && len(input.Resolvers) <= 128
}

func Evaluate(input Input) Result {
	return EvaluateWithCatalog(input, DefaultCatalog(), "en")
}

func EvaluateWithCatalog(input Input, cat Catalog, lang string) Result {
	if lang != "zh" {
		lang = "en"
	}
	result := Result{Resolvers: make([]Resolver, 0, len(input.Resolvers))}
	if input.Exit != nil {
		exit := *input.Exit
		exit.IP = address(exit.IP)
		if exit.Country != "LOCAL" {
			exit.Country = country(exit.Country)
		}
		exit.ASN = normalizeASN(exit.ASN)

		cleaned := cleanNetwork(exit.Network)
		var alias CatalogEntry
		var hasAlias bool
		var asnEntry CatalogEntry
		var hasASN bool
		if cat != nil {
			if cleaned != "" {
				alias, hasAlias = cat.MatchNetworkAlias(cleaned)
			}
			if asnNum := parseASNNumber(exit.ASN); asnNum > 0 {
				asnEntry, hasASN = cat.LookupASN(asnNum)
			}
		}

		if exit.Type == "" {
			if (hasAlias && alias.Role == "access") || (hasASN && asnEntry.Role == "access") {
				exit.Type = "access"
			}
		}

		if hasAlias {
			exit.Network = entryDisplayName(alias, lang)
		} else if lang == "en" && containsHan(cleaned) && hasASN {
			exit.Network = entryDisplayName(asnEntry, lang)
		} else if lang == "zh" && hasASN && asnEntry.NameZH != "" && containsHan(asnEntry.NameZH) {
			exit.Network = asnEntry.NameZH
		} else if cleaned != "" && !(lang == "en" && containsHan(cleaned)) {
			exit.Network = cleaned
		} else if hasASN {
			exit.Network = entryDisplayName(asnEntry, lang)
		} else {
			exit.Network = ""
		}
		result.Exit = &exit
	}
	for _, resolver := range input.Resolvers {
		resolver = normalizeResolver(resolver, cat, lang)
		if resolver.IP != "" {
			result.Resolvers = append(result.Resolvers, resolver)
		}
	}
	result.Verdict = assess(result.Exit, result.Resolvers, input.ObservedRounds, input.TotalRounds)
	result.Verdict.PolicyVersion = PolicyVersion
	return result
}
