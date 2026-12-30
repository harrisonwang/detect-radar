package ipintel

import (
	"os"
	"testing"

	"detect-radar/internal/testutil"
)

func TestMain(m *testing.M) {
	testutil.InitDefaultCatalog()
	os.Exit(m.Run())
}
