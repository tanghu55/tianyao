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
version=$(node -p 'require("./package.json").version')
label=com.tanghu55.tianyao.network
build=$(mktemp -d "$PWD/.tmp/network-build.XXXXXX")
trap 'rm -rf "$build"' EXIT
root="$build/root"
base="$root/Library/PrivilegedHelperTools/$label"
resources="$app/Contents/Resources"
mkdir -p "$base" "$root/Library/LaunchDaemons" "$resources/bin" "$build/scripts"
cp "native/network/$label.plist" "$root/Library/LaunchDaemons/"
xcrun swiftc -O -target "$cpu-apple-macos11" -import-objc-header native/network/Bridge.h \
  native/network/{main,Proxy,Tunnel,Signature}.swift -o "$base/service"
bash scripts/self-sign.sh runtime "$base/service"

# Pin the final signed bytes in the service installer without packing a second core.
# rcodesign signs Mach-O resources again in the app, so use the same time and flags.
name="sing-box-$core"
time=$(date -u +%FT%TZ)
cp "resources/bin/$name" "$resources/bin/$name"
cp "resources/bin/$name" "$build/$name"
bash scripts/self-sign.sh core "$build/$name" "$time"
digest=$(shasum -a 256 "$build/$name" | cut -d' ' -f1)
for script in preinstall postinstall; do
  sed -e "s/@CORE@/$name/g" -e "s/@SHA256@/$digest/g" "scripts/network-pkg/$script" > "$build/scripts/$script"
  chmod 755 "$build/scripts/$script"
done
pkgbuild --root "$root" --install-location / --ownership recommended --identifier "$label" \
  --scripts "$build/scripts" --version "$version" "$build/network.pkg"
bash scripts/self-sign.sh pkg "$build/network.pkg" "$resources/TianyaoNetwork.pkg"
bash scripts/self-sign.sh app "$app" "$time" "$name"
cmp "$build/$name" "$resources/bin/$name"
