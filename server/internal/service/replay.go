package service

import (
	"encoding/json"

	"detect-radar/internal/model"
)

const (
	SkipMalformedJSON = "malformed_json"
	SkipNotScanEvent  = "not_scan_event"
	SkipOldFormat     = "old_format_no_analysis"
)

type ReplayResult struct {
	Replayable bool   `json:"replayable"`
	SkipReason string `json:"skip_reason,omitempty"`
	ScanID     string `json:"scan_id,omitempty"`

	OldGrade     string `json:"old_grade,omitempty"`
	NewGrade     string `json:"new_grade,omitempty"`
	GradeChanged bool   `json:"grade_changed"`

	AddedCodes   []string `json:"added_codes,omitempty"`
	RemovedCodes []string `json:"removed_codes,omitempty"`

	Changed bool `json:"changed"`
}

type journalLine struct {
	Event     string `json:"event"`
	ScanID    string `json:"scan_id"`
	Scenario  string `json:"scenario"`
	IP        string `json:"ip"`
	Grade     string `json:"grade"`
	Diagnosis []struct {
		Code   string `json:"code"`
		Status string `json:"status"`
	} `json:"diagnosis"`
	Identity struct {
		FraudScore int `json:"fraud_score"`
	} `json:"identity"`
	Intel *struct {
		IP                 string   `json:"ip"`
		Country            string   `json:"country"`
		ASN                string   `json:"asn"`
		Org                string   `json:"org"`
		IsMobile           bool     `json:"is_mobile"`
		IsVPN              bool     `json:"is_vpn"`
		IsProxy            bool     `json:"is_proxy"`
		IsResidentialProxy bool     `json:"is_residential_proxy"`
		IsTor              bool     `json:"is_tor"`
		IsRelay            bool     `json:"is_relay"`
		IsAnonymous        bool     `json:"is_anonymous"`
		HumanRatio         *float64 `json:"human_ratio"`
	} `json:"intel"`
	Analysis json.RawMessage `json:"analysis"`
}

func ReplayLine(line []byte) ReplayResult {
	var jl journalLine
	if err := json.Unmarshal(line, &jl); err != nil {
		return ReplayResult{SkipReason: SkipMalformedJSON}
	}
	if jl.Event != "scan" {
		return ReplayResult{SkipReason: SkipNotScanEvent}
	}
	if len(jl.Analysis) == 0 || string(jl.Analysis) == "null" {
		return ReplayResult{SkipReason: SkipOldFormat, ScanID: jl.ScanID}
	}

	var analysis model.ScanAnalysis
	if err := json.Unmarshal(jl.Analysis, &analysis); err != nil {
		return ReplayResult{SkipReason: SkipMalformedJSON, ScanID: jl.ScanID}
	}

	intel := &model.IPIntel{IP: jl.IP, FraudScore: jl.Identity.FraudScore}
	if jl.Intel != nil {
		if jl.Intel.IP != "" {
			intel.IP = jl.Intel.IP
		}
		intel.Country = jl.Intel.Country
		intel.ASN = jl.Intel.ASN
		intel.Org = jl.Intel.Org
		intel.IsMobile = jl.Intel.IsMobile
		intel.IsVPN = jl.Intel.IsVPN
		intel.IsProxy = jl.Intel.IsProxy
		intel.IsResidentialProxy = jl.Intel.IsResidentialProxy
		intel.IsTor = jl.Intel.IsTor
		intel.IsRelay = jl.Intel.IsRelay
		intel.IsAnonymous = jl.Intel.IsAnonymous
		intel.HumanRatio = jl.Intel.HumanRatio
	}

	newGrade, newDiag := gradeForScenario(analysis, intel, jl.Scenario)

	oldCodes := make(map[string]bool, len(jl.Diagnosis))
	for _, d := range jl.Diagnosis {
		if d.Code != "" {
			oldCodes[d.Code] = true
		}
	}
	newCodes := make(map[string]bool, len(newDiag))
	for _, d := range newDiag {
		if d.Code != "" {
			newCodes[d.Code] = true
		}
	}

	var added, removed []string
	for _, r := range diagnosisRules {
		if newCodes[r.Code] && !oldCodes[r.Code] {
			added = append(added, r.Code)
		}
		if oldCodes[r.Code] && !newCodes[r.Code] {
			removed = append(removed, r.Code)
		}
	}

	oldGrade := jl.Grade
	if oldGrade == "" {
		oldGrade = "v1"
	}
	res := ReplayResult{
		Replayable:   true,
		ScanID:       jl.ScanID,
		OldGrade:     oldGrade,
		NewGrade:     newGrade,
		GradeChanged: oldGrade != newGrade,
		AddedCodes:   added,
		RemovedCodes: removed,
	}
	res.Changed = res.GradeChanged || len(added) > 0 || len(removed) > 0
	return res
}
