package model

type ReputationResult struct {
	IP               string   `json:"ip"`
	Level            string   `json:"level"`
	BlacklistHit     bool     `json:"blacklist_hit"`
	BlacklistSources []string `json:"blacklist_sources"`
	IsTorExit        bool     `json:"is_tor_exit"`
	CheckedSources   []string `json:"checked_sources"`
}
