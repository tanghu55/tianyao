#!/bin/bash
# Project-specific signing identity. The private key stays outside source and build artifacts.
set +x
set -euo pipefail
umask 077
export LC_ALL=C
root=$(cd "$(dirname "$0")/.." && pwd)
home="$HOME/Library/Application Support/Tianyao Signing"
cert="$home/release.crt"
key="$home/release.p12"
service=com.tanghu55.tianyao.release-signing
fail() { echo "$*" >&2; exit 1; }
fingerprint() {
  /usr/bin/openssl x509 -in "$cert" -noout -fingerprint -sha256 | cut -d= -f2 | tr -d :
}
read_pass() {
  /usr/bin/security find-generic-password -a "$(fingerprint)" -s "$service" -w
}
initialize() {
  [[ ! -L "$home" ]] || fail '签名目录不能是符号链接'
  mkdir -p "$home"
  chmod 700 "$home"
  if [[ -e "$key" || -e "$cert" ]]; then
    [[ -s "$key" && -s "$cert" ]] || fail '签名材料不完整，请从备份恢复。'
    return
  fi
  mkdir "$home/initializing" || fail '签名证书正在创建中'
  local dir="$home/initializing"
  trap 'rm -rf "$home/initializing"' EXIT
  cat > "$dir/identity.cnf" <<'CONF'
[req]
distinguished_name = name
prompt = no
x509_extensions = signing
[name]
CN = Tianyao Release Signing
O = Tianyao
[signing]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
subjectKeyIdentifier = hash
CONF
  local pass account
  pass=$(/usr/bin/openssl rand -hex 32)
  printf '%s\n' "$pass" | /usr/bin/openssl req -new -newkey rsa:3072 -sha256 -x509 -days 3650 \
    -config "$dir/identity.cnf" -keyout "$dir/encrypted.key" -out "$dir/release.crt" -passout stdin
  printf '%s\n%s\n' "$pass" "$pass" | /usr/bin/openssl pkcs12 -export -in "$dir/release.crt" \
    -inkey "$dir/encrypted.key" -out "$dir/release.p12" -passin stdin -passout stdin
  account=$(cert="$dir/release.crt" fingerprint)
  # Pass the generated random secret on stdin, never as an argument or in a build log.
  printf 'add-generic-password -a %s -s %s -w %s\n' "$account" "$service" "$pass" |
    /usr/bin/security -i >/dev/null 2>&1
  [[ "$(cert="$dir/release.crt" read_pass)" == "$pass" ]] || fail '无法在本机钥匙串保存签名密钥的保护口令'
  mv "$dir/release.p12" "$key"
  mv "$dir/release.crt" "$cert"
}
prepare_tool() {
  local digest archiveDigest arch name archive
  case "$(uname -m)" in
    arm64) arch=aarch64
      archiveDigest=d1a532150adaf90048260d76359261aa716abafc45c53c5dc18845029184334a
      digest=6c4623db45f1d89af439a2ce42fd65798ef56aaaa3e4ced48879be05f750aacb ;;
    x86_64) arch=x86_64
      archiveDigest=14ef11bedd51a8d95eafd767939ae96d5900e5a61511bef75bb21db6e7c74140
      digest=21588902f0698182c21b14d9623c424eb32595f675ace5b31dc1c3f3b0223ec1 ;;
    *) fail '需要 Apple Silicon 或 Intel Mac' ;;
  esac
  name=apple-codesign-0.29.0-$arch-apple-darwin
  local cache="$root/.tmp/sign-tools"
  mkdir -p "$cache"
  tool="$cache/$name/rcodesign"
  archive="$cache/$name.tar.gz"
  if [[ ! -x "$tool" ]]; then
    if [[ ! -f "$archive" ]]; then
      /usr/bin/curl -fsSL --retry 2 "https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign%2F0.29.0/$name.tar.gz" -o "$archive.download"
      mv "$archive.download" "$archive"
    fi
    [[ "$(shasum -a 256 "$archive" | cut -d' ' -f1)" == "$archiveDigest" ]] || fail '签名工具压缩包校验失败'
    tar -C "$cache" -xzf "$archive" "$name/rcodesign" "$name/COPYING"
  fi
  [[ "$(shasum -a 256 "$tool" | cut -d' ' -f1)" == "$digest" ]] || fail '签名工具校验失败'
}
sign() {
  prepare_tool
  read_pass | "$tool" -C /dev/null sign --timestamp-url none --p12-file "$key" --p12-password-file /dev/stdin "$@"
}
verify_code() {
  /usr/bin/codesign --verify --deep --all-architectures --strict "$1"
  local tmp
  tmp=$(mktemp -d)
  /usr/bin/codesign -d --extract-certificates="$tmp/leaf" "$1" 2>/dev/null
  /usr/bin/openssl x509 -in "$cert" -outform der | cmp - "$tmp/leaf0"
  rm -rf "$tmp"
}
verify_pkg() {
  local result status=0
  result=$(/usr/sbin/pkgutil --check-signature "$1" 2>&1) || status=$?
  # pkgutil returns 1 for a valid signature with a self-signed, untrusted leaf.
  if [[ $status != 0 && "$result" != *'Status: signed by untrusted certificate'* ]]; then
    fail "$result"
  fi
  [[ "$(echo "$result" | tr -d '[:space:]')" == *"$(fingerprint)"* ]] || fail '安装包签名证书不一致'
}
if [[ "$1" == init ]]; then initialize; fi
# Installed packages must be readable by the console user, including root-owned bundles.
umask 022
[[ -s "$key" && -s "$cert" ]] || fail '请先运行 npm run signing:init'
/usr/bin/openssl x509 -in "$cert" -checkend 86400 -noout >/dev/null || fail '签名证书即将到期'
case "$1" in
  init) prepare_tool; echo "Tianyao SHA-256 $(fingerprint)" ;;
  fingerprint) fingerprint ;;
  app) sign --signing-time "$3" --code-signature-flags "Contents/Resources/bin/$4:runtime" "$2"; verify_code "$2" ;;
  core) sign --signing-time "$3" --code-signature-flags runtime --binary-identifier "$(basename "$2")" "$2"; verify_code "$2" ;;
  dmg) sign "$2"; verify_code "$2" ;;
  runtime) sign --code-signature-flags runtime --binary-identifier "com.tanghu55.tianyao.network.$(basename "$2")" "$2"; verify_code "$2" ;;
  pkg) sign "$2" "$3"; verify_pkg "$3" ;;
  verify-pkg) verify_pkg "$2" ;;
  verify-code) verify_code "$2" ;;
  *) fail '未知签名操作' ;;
esac
