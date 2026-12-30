package netcatalog

import (
	"os"
	"testing"
)

func TestMain(m *testing.M) {
	cat, err := NewNetworkCatalogFromSeedFile("")
	if err == nil && cat != nil {
		SetDefaultCatalog(cat)
	}
	os.Exit(m.Run())
}
