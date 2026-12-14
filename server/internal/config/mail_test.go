package config

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/spf13/viper"
)

func TestMailYAML(t *testing.T) {
	for _, tc := range []struct {
		name, account, token, from, to string
		enabled, valid                 bool
	}{
		{"disabled", "", "", "", "", false, true},
		{"account_only", strings.Repeat("a", 32), "", "", "", false, false},
		{"token_only", "", "token", "", "", false, false},
		{"defaults", strings.Repeat("a", 32), "token", "", "", true, true},
		{"custom_addresses", strings.Repeat("a", 32), "token", "notify@example.com", "inbox@example.com", true, true},
		{"bad_account", "../path", "token", "", "", false, false},
		{"bad_from", strings.Repeat("a", 32), "token", "Display <from@example.com>", "", false, false},
		{"multiple_recipients", strings.Repeat("a", 32), "token", "", "a@example.com,b@example.com", false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			viper.Reset()
			defer viper.Reset()
			path := filepath.Join(t.TempDir(), "config.yaml")
			yaml := fmt.Sprintf("mail:\n  account_id: %q\n  api_token: %q\n", tc.account, tc.token)
			if tc.from != "" {
				yaml += fmt.Sprintf("  from: %q\n", tc.from)
			}
			if tc.to != "" {
				yaml += fmt.Sprintf("  to: %q\n", tc.to)
			}
			if err := os.WriteFile(path, []byte(yaml), 0600); err != nil {
				t.Fatal(err)
			}
			viper.AddConfigPath(filepath.Dir(path))
			loaded, err := Load()
			if (err == nil) != tc.valid {
				t.Fatalf("err=%v valid=%v", err, tc.valid)
			}
			if !tc.valid {
				if !strings.Contains(err.Error(), "mail") {
					t.Fatalf("unexpected configuration error: %v", err)
				}
				return
			}
			cfg := loaded.Mail
			if cfg.Enabled() != tc.enabled {
				t.Fatalf("enabled=%v", cfg.Enabled())
			}
			if cfg.AccountID != tc.account || cfg.APIToken != tc.token {
				t.Fatal("account_id/api_token were not loaded from YAML")
			}
			if tc.name == "defaults" && (cfg.From != "noreply@detectradar.com" || cfg.To != "feedback@detectradar.com") {
				t.Fatal("wrong default addresses")
			}
			if tc.name == "custom_addresses" && (cfg.From != tc.from || cfg.To != tc.to) {
				t.Fatal("custom addresses were not loaded")
			}
		})
	}
}

func TestMailOmitted(t *testing.T) {
	viper.Reset()
	defer viper.Reset()
	path := filepath.Join(t.TempDir(), "config.yaml")
	if err := os.WriteFile(path, []byte("server:\n  port: ':8080'\n"), 0600); err != nil {
		t.Fatal(err)
	}
	viper.AddConfigPath(filepath.Dir(path))
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Mail.Enabled() {
		t.Fatal("mail must be disabled when configuration is omitted")
	}
}
