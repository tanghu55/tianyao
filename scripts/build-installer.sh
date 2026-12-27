#!/bin/bash
# Build a single Installer transaction for both the app and network service.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(node -p 'require("./package.json").version')
case "$1" in
  arm64) sourceApp=release/mac-arm64/Tianyao.app ;;
  x64) sourceApp=release/mac/Tianyao.app ;;
  *) exit 1 ;;
esac
tmp=$(mktemp -d "$PWD/.tmp/installer.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/root"
ditto "$sourceApp" "$tmp/root/Tianyao.app"
pkgbuild --analyze --root "$tmp/root" "$tmp/components.plist"
plutil -replace 0.BundleIsRelocatable -bool NO "$tmp/components.plist"
plutil -replace 0.BundleOverwriteAction -string upgrade "$tmp/components.plist"
pkgbuild --root "$tmp/root" --install-location /Applications --component-plist "$tmp/components.plist" \
  --identifier com.tanghu55.tianyao.app --version "$version" "$tmp/Tianyao.pkg"
productbuild --synthesize --package "$tmp/Tianyao.pkg" --package .tmp/network/TianyaoNetwork.pkg "$tmp/Distribution"
python3 - "$tmp/Distribution" <<'PY'
import sys, xml.etree.ElementTree as ET
file = sys.argv[1]
xml = ET.parse(file)
root = xml.getroot()
ET.SubElement(root, 'title').text = '天耀 Tianyao · 应用与网络服务'
ET.SubElement(root, 'domains', enable_localSystem='true', enable_currentUserHome='false', enable_anywhere='false')
for opt in root.findall('options'):
    opt.set('hostArchitectures', 'arm64,x86_64')
for pkg in root.findall('pkg-ref'):
    if pkg.get('id') == 'com.tanghu55.tianyao.app' and pkg.get('version'):
        ET.SubElement(ET.SubElement(pkg, 'must-close'), 'app', id='com.tanghu55.tianyao')
xml.write(file, encoding='utf-8', xml_declaration=True)
PY
productbuild --distribution "$tmp/Distribution" --package-path "$tmp" --package-path .tmp/network \
  "$tmp/full.pkg"
bash scripts/self-sign.sh pkg "$tmp/full.pkg" "release/Tianyao-$version-$1.pkg"
