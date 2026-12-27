#!/bin/sh
# Installs the Tianyao network service as root. scripts/build-network.sh fills in
# the build-specific values; the app runs this through a single osascript
# administrator authorization. It accepts no arguments and never handles account
# credentials itself.
set -eu
umask 077
export LC_ALL=C

label=com.tanghu55.tianyao.network
app=/Applications/Tianyao.app
payload="$app/Contents/Resources/network"
core="$app/Contents/Resources/bin/@CORE@"
helper=/Library/PrivilegedHelperTools
base="$helper/$label"
plist="/Library/LaunchDaemons/$label.plist"
socket="/var/run/$label.sock"
expected_core=@CORE_SHA256@
expected_service=@SERVICE_SHA256@
expected_plist=@PLIST_SHA256@

fail() {
    printf '%s\n' "$1" >&2
    exit 1
}
digest() {
    /usr/bin/shasum -a 256 "$1" | /usr/bin/cut -d' ' -f1
}
certificate() {
    cert_dir=$(/usr/bin/mktemp -d "$stage/cert.XXXXXX") || return 1
    if ! /usr/bin/codesign -d --extract-certificates="$cert_dir/leaf" "$1" >/dev/null 2>&1; then
        /bin/rm -rf "$cert_dir"
        return 1
    fi
    if [ ! -s "$cert_dir/leaf0" ]; then
        /bin/rm -rf "$cert_dir"
        return 1
    fi
    /usr/bin/shasum -a 256 "$cert_dir/leaf0" | /usr/bin/cut -d' ' -f1
    /bin/rm -rf "$cert_dir"
}

[ "$#" -eq 0 ] || fail '安装参数无效'
[ "$(/usr/bin/id -u)" = 0 ] || fail '需要管理员权限'
[ -d "$app" ] && [ ! -L "$app" ] || fail '未找到 /Applications/Tianyao.app，请从「应用程序」启动天耀'
[ -f "$core" ] && [ ! -L "$core" ] || fail '内置 sing-box 内核缺失，请重新下载对应芯片的安装包'
[ -f "$payload/service" ] && [ ! -L "$payload/service" ] || fail '内置网络服务缺失，请重新下载安装包'
[ -f "$payload/$label.plist" ] && [ ! -L "$payload/$label.plist" ] || fail '网络服务配置缺失，请重新下载安装包'
owner=$(/usr/bin/stat -f %u /dev/console) || fail '无法确定当前登录用户'
[ "$owner" -ge 501 ] || fail '请先登录桌面账户后再安装网络服务'

# Verify the signed application bundle before trusting anything inside it.
/usr/bin/codesign --verify --strict --deep --all-architectures -R='identifier "com.tanghu55.tianyao"' "$app" >/dev/null 2>&1 ||
    fail '天耀应用签名校验失败，请重新下载安装包'

# Prepare a root-owned directory and stage every file before replacing anything.
if [ -e "$helper" ] || [ -L "$helper" ]; then
    [ -d "$helper" ] && [ ! -L "$helper" ] || fail '系统辅助工具目录异常'
else
    /bin/mkdir -m 755 "$helper" || fail '无法创建系统辅助工具目录'
fi
[ "$(/usr/bin/stat -f %u "$helper")" = 0 ] || fail '系统辅助工具目录所有权异常'
if [ -e "$base" ] || [ -L "$base" ]; then
    [ -d "$base" ] && [ ! -L "$base" ] || fail '网络服务目录异常'
    [ "$(/usr/bin/stat -f %u "$base")" = 0 ] || fail '网络服务目录所有权异常'
else
    /bin/mkdir -m 755 "$base" || fail '无法创建网络服务目录'
fi
/usr/sbin/chown root:wheel "$base" || fail '无法设置网络服务目录权限'
/bin/chmod 755 "$base" || fail '无法设置网络服务目录权限'
stage=$(/usr/bin/mktemp -d "$base/.install.XXXXXX") || fail '无法创建安装临时目录'
trap 'status=$?; /bin/rm -rf "$stage"; exit $status' EXIT
trap 'exit 1' HUP INT TERM

app_cert=$(certificate "$app") || fail '无法读取天耀应用签名证书'
[ -n "$app_cert" ] || fail '无法读取天耀应用签名证书'

# Copy into the root-owned staging directory; never run binaries from the app as root.
/bin/cat "$core" > "$stage/bridge" || fail '无法读取内置 sing-box 内核'
/bin/cat "$payload/service" > "$stage/service" || fail '无法读取内置网络服务'
/bin/cat "$payload/$label.plist" > "$stage/plist" || fail '无法读取网络服务配置'
/bin/chmod 755 "$stage/service" "$stage/bridge" || fail '无法设置安装文件权限'

[ "$(digest "$stage/bridge")" = "$expected_core" ] || fail '内置 sing-box 内核校验失败，请重新下载对应芯片的安装包'
[ "$(digest "$stage/service")" = "$expected_service" ] || fail '网络服务校验失败，请重新下载安装包'
[ "$(digest "$stage/plist")" = "$expected_plist" ] || fail '网络服务配置校验失败，请重新下载安装包'

/usr/bin/codesign --verify --strict "$stage/service" >/dev/null 2>&1 || fail '网络服务签名校验失败，请重新下载安装包'
/usr/bin/codesign --verify --strict "$stage/bridge" >/dev/null 2>&1 || fail '内置 sing-box 内核签名校验失败，请重新下载安装包'
[ "$(certificate "$stage/service")" = "$app_cert" ] || fail '网络服务签名证书与天耀应用不一致'
[ "$(certificate "$stage/bridge")" = "$app_cert" ] || fail '内置 sing-box 内核签名证书与天耀应用不一致'

printf '%s\n' "$owner" > "$stage/owner" || fail '无法记录安装用户'
/bin/chmod 600 "$stage/owner" || fail '无法设置安装文件权限'

if /bin/launchctl print "system/$label" >/dev/null 2>&1; then
    /bin/launchctl bootout "system/$label" >/dev/null 2>&1 || true
    tries=0
    while /bin/launchctl print "system/$label" >/dev/null 2>&1 && [ "$tries" -lt 30 ]; do
        /bin/sleep 0.1
        tries=$((tries + 1))
    done
    /bin/launchctl print "system/$label" >/dev/null 2>&1 && fail '无法停止旧版网络服务，请重启电脑后重试'
fi
if [ -S "$socket" ] || [ -e "$socket" ] || [ -L "$socket" ]; then
    /bin/rm -f "$socket" || fail '无法清理旧版网络服务套接字'
fi

/bin/mv -f "$stage/service" "$base/service" || fail '无法安装网络服务'
/bin/mv -f "$stage/bridge" "$base/bridge" || fail '无法安装内置 sing-box 内核'
/bin/mv -f "$stage/owner" "$base/owner" || fail '无法安装网络服务配置'
/bin/mv -f "$stage/plist" "$plist" || fail '无法安装网络服务启动项'
/usr/sbin/chown root:wheel "$base/service" "$base/bridge" "$base/owner" "$plist" || fail '无法设置安装文件权限'
/bin/chmod 755 "$base/service" "$base/bridge" || fail '无法设置安装文件权限'
/bin/chmod 600 "$base/owner" || fail '无法设置安装文件权限'
/bin/chmod 644 "$plist" || fail '无法设置安装文件权限'

/bin/launchctl bootstrap system "$plist" >/dev/null 2>&1 || fail '无法启动网络服务，请检查系统后台项目权限后重试'

waited=0
while [ ! -S "$socket" ] && [ "$waited" -lt 50 ]; do
    /bin/sleep 0.1
    waited=$((waited + 1))
done
[ -S "$socket" ] || fail '网络服务启动超时，请检查系统后台项目权限后重试'
