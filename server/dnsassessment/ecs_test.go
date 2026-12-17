package dnsassessment

import "testing"

func TestEvaluateECSSubnetLeakAndSafeCases(t *testing.T) {
	t.Run("public DNS carrying cross-region residential ECS triggers suspected", func(t *testing.T) {
		res := EvaluateWithCatalog(Input{
			Exit: &Exit{
				IP:      "154.17.12.34",
				Country: "US",
				Network: "DMIT",
				ASN:     "AS906",
				Type:    "hosting",
			},
			Resolvers: []Resolver{
				{
					IP:          "74.125.18.133",
					Country:     "US",
					ISP:         "Google Public DNS",
					NetworkType: "public",
					ECS: &ECSSubnet{
						Subnet:      "101.88.12.0/24",
						Country:     "CN",
						ISP:         "China Telecom",
						ASN:         "AS4134",
						NetworkType: "access",
					},
				},
			},
			ObservedRounds: 1,
			TotalRounds:    1,
		}, nil, "en")

		if res.Verdict.State != "suspected" || res.Verdict.Reason != "ecs-cross-region-isp" {
			t.Fatalf("expected ecs-cross-region-isp suspected verdict, got %+v", res.Verdict)
		}
		if len(res.Resolvers) != 1 || res.Resolvers[0].ECS == nil || !res.Resolvers[0].ECS.Suspect {
			t.Fatalf("expected resolver ECS to be marked suspect, got %+v", res.Resolvers)
		}
		if len(res.Verdict.Networks) != 1 || res.Verdict.Networks[0] != "China Telecom" {
			t.Fatalf("expected suspect network China Telecom, got %+v", res.Verdict.Networks)
		}
	})

	t.Run("public DNS carrying proxy/hosting ECS stays clear", func(t *testing.T) {
		res := EvaluateWithCatalog(Input{
			Exit: &Exit{
				IP:      "154.17.12.34",
				Country: "US",
				Network: "DMIT",
				ASN:     "AS906",
				Type:    "hosting",
			},
			Resolvers: []Resolver{
				{
					IP:          "74.125.18.133",
					Country:     "US",
					ISP:         "Google Public DNS",
					NetworkType: "public",
					ECS: &ECSSubnet{
						Subnet:      "154.17.12.0/24",
						Country:     "US",
						ISP:         "DMIT",
						ASN:         "AS906",
						NetworkType: "hosting",
					},
				},
			},
			ObservedRounds: 1,
			TotalRounds:    1,
		}, nil, "en")

		if res.Verdict.State != "clear" {
			t.Fatalf("expected clear verdict for hosting ECS, got %+v", res.Verdict)
		}
		if res.Resolvers[0].ECS.Suspect {
			t.Fatalf("expected hosting ECS not suspect")
		}
	})

	t.Run("same-region residential exit with matching ISP ECS stays clear", func(t *testing.T) {
		res := EvaluateWithCatalog(Input{
			Exit: &Exit{
				IP:      "101.88.12.55",
				Country: "CN",
				Network: "China Telecom",
				ASN:     "AS4134",
				Type:    "access",
			},
			Resolvers: []Resolver{
				{
					IP:          "223.5.5.5",
					Country:     "CN",
					ISP:         "AliDNS",
					NetworkType: "public",
					ECS: &ECSSubnet{
						Subnet:      "101.88.12.0/24",
						Country:     "CN",
						ISP:         "China Telecom",
						ASN:         "AS4134",
						NetworkType: "access",
					},
				},
			},
			ObservedRounds: 1,
			TotalRounds:    1,
		}, nil, "en")

		if res.Verdict.State != "clear" {
			t.Fatalf("expected clear verdict for same-ISP direct exit ECS, got %+v", res.Verdict)
		}
	})

	t.Run("english mode strips Han characters from unclassified hosting ECS", func(t *testing.T) {
		res := EvaluateWithCatalog(Input{
			Exit: &Exit{IP: "154.17.12.34", Country: "US", Network: "DMIT", ASN: "AS906", Type: "hosting"},
			Resolvers: []Resolver{
				{
					IP:          "8.8.8.8",
					Country:     "US",
					ISP:         "Google Public DNS",
					NetworkType: "public",
					ECS: &ECSSubnet{
						Subnet:      "154.17.12.0/24",
						Country:     "US",
						ISP:         "某未知机房",
						ASN:         "AS999999",
						NetworkType: "hosting",
					},
				},
			},
			ObservedRounds: 1,
			TotalRounds:    1,
		}, DefaultCatalog(), "en")

		if len(res.Resolvers) != 1 || res.Resolvers[0].ECS == nil {
			t.Fatalf("expected normalized ECS")
		}
		if res.Resolvers[0].ECS.ISP != "" {
			t.Fatalf("expected Han hosting ECS ISP stripped in en mode, got %q", res.Resolvers[0].ECS.ISP)
		}
	})
}
