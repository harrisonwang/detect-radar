#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> [1/6] Client typecheck & build"
(cd "$ROOT/client" && npx astro check && npm run build)

echo "==> [2/6] Repo contract checks (SEO, snippets, headings, CSS, terminology, deploy, modules, macOS)"
node "$ROOT/scripts/check-contracts.mjs"

echo "==> [3/6] Layout zero-horizontal-overflow check (375px + 1440px)"
node "$ROOT/scripts/check-overflow.mjs"

echo "==> [4/6] Server tests & CGO_ENABLED=0 linux/amd64 build"
(
  cd "$ROOT/server"
  go test ./...
  tmp_bin="$(mktemp -t detectradar-server.XXXXXX)"
  trap 'rm -f "$tmp_bin"' EXIT
  GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o "$tmp_bin" ./cmd/server
)

echo "==> [5/6] Crawler gofmt, vet & tests"
(
  cd "$ROOT/crawler"
  unformatted="$(gofmt -l .)"
  if [ -n "$unformatted" ]; then
    echo "gofmt needed:"
    echo "$unformatted"
    exit 1
  fi
  go vet ./...
  go test ./...
)

echo "==> [6/6] macOS Swift tests"
if [ "$(uname -s)" = "Darwin" ]; then
  (
    cd "$ROOT/macos"
    swift test --disable-xctest \
      -Xswiftc -plugin-path \
      -Xswiftc /Library/Developer/CommandLineTools/usr/lib/swift/host/plugins/testing
  )
else
  echo "Skipped macOS Swift tests on non-Darwin host."
fi

echo "==> All checks passed."
