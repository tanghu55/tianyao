#!/bin/bash
# Assemble one architecture at a time, before electron-builder archives the app.
set -euo pipefail
app=$1
cd "$(dirname "$0")/.."
case "$2" in
  arm64) cpu=arm64; core=darwin-arm64 ;;
  x64) cpu=x86_64; core=darwin-amd64 ;;
  *) echo "Unsupported architecture: $2" >&2; exit 1 ;;
esac
node scripts/fetch-cores.mjs "$core"
label=com.tanghu55.tianyao.network
build=$(mktemp -d "$PWD/.tmp/network-build.XXXXXX")
trap 'rm -rf "$build"' EXIT
resources="$app/Contents/Resources"
network="$resources/network"
mkdir -p "$resources/bin" "$network" "$build"
rm -f "$resources/TianyaoNetwork.pkg"

# Compile and sign the network service that the app installs on demand.
# rcodesign signs Mach-O resources again in the app, so use the same time and flags.
time=$(date -u +%FT%TZ)
xcrun swiftc -O -target "$cpu-apple-macos11" -import-objc-header native/network/Bridge.h \
  native/network/{main,Proxy,Tunnel,Signature}.swift -o "$build/service"
bash scripts/self-sign.sh runtime "$build/service" "$time"
cp "$build/service" "$network/service"
cp "native/network/$label.plist" "$network/$label.plist"

# Pin the final signed bytes in the root installer without packing a second core.
name="sing-box-$core"
cp "resources/bin/$name" "$build/$name"
bash scripts/self-sign.sh core "$build/$name" "$time"
coreDigest=$(shasum -a 256 "$build/$name" | cut -d' ' -f1)
serviceDigest=$(shasum -a 256 "$build/service" | cut -d' ' -f1)
plistDigest=$(shasum -a 256 "$network/$label.plist" | cut -d' ' -f1)
sed -e "s/@CORE@/$name/g" \
  -e "s/@CORE_SHA256@/$coreDigest/g" \
  -e "s/@SERVICE_SHA256@/$serviceDigest/g" \
  -e "s/@PLIST_SHA256@/$plistDigest/g" \
  scripts/network-install.sh > "$network/install.sh"
chmod 644 "$network/install.sh"
cp "$build/$name" "$resources/bin/$name"
bash scripts/self-sign.sh app "$app" "$time" "$name"
cmp "$build/$name" "$resources/bin/$name"
cmp "$build/service" "$network/service"
