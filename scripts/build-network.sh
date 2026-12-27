#!/bin/bash
# Build only. The macOS Installer handles authorization, never the app.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .tmp
bash scripts/self-sign.sh init
node scripts/fetch-cores.mjs darwin-arm64 darwin-amd64
version=$(node -p 'require("./package.json").version')
label=com.tanghu55.tianyao.network
build=$(mktemp -d "$PWD/.tmp/network-build.XXXXXX")
trap 'rm -rf "$build"' EXIT
root="$build/root"
base="$root/Library/PrivilegedHelperTools/$label"
mkdir -p "$base" "$root/Library/LaunchDaemons" .tmp/network
cp "native/network/$label.plist" "$root/Library/LaunchDaemons/"
for arch in arm64 x86_64; do
  xcrun swiftc -O -target "$arch-apple-macos11" -import-objc-header native/network/Bridge.h \
    native/network/{main,Proxy,Tunnel,Signature}.swift -o "$build/$arch"
done
lipo -create "$build/arm64" "$build/x86_64" -output "$base/service"
lipo -create resources/bin/sing-box-darwin-{arm64,amd64} -output "$base/bridge"
for bin in "$base/service" "$base/bridge"; do
  bash scripts/self-sign.sh runtime "$bin"
done
pkgbuild --root "$root" --install-location / --ownership recommended --identifier "$label" \
  --scripts scripts/network-pkg --version "$version" "$build/network.pkg"
bash scripts/self-sign.sh pkg "$build/network.pkg" .tmp/network/TianyaoNetwork.pkg
