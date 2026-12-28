import { REMOTE_BIN, REMOTE_SERVICE } from '../../shared/constants'
import type {
  LiveNetIface,
  LiveSample,
  ServerBlockDevice,
  ServerCpuDetails,
  ServerDetails,
  ServerDisk,
  ServerInfo,
  ServerListening,
  ServerLogin,
  ServerMemoryDetails,
  ServerNetIface,
  ServerProcess
} from '../../shared/types'

/**
 * 远端实时采样脚本（POSIX sh）：每约 1 秒输出一个以 @@END 结尾的数据块。
 * 只读取 /proc、/sys 与少量只读命令，不修改服务器任何状态。
 * 每 3 次采样附带一次 ps 进程快照。
 */
export const LIVE_SCRIPT = `LC_ALL=C; export LC_ALL
n=0
while :; do
  n=$((n+1))
  echo "@@BEGIN $(date +%s)"
  set -- /proc/[0-9]*
  echo "@@PROC $#"
  awk '
    $1 ~ /^cpu[0-9]+$/ { s=""; for (i=2; i<=NF && i<=11; i++) s=s" "$i; print "@@CPU " substr($1,4) s }
    $1 == "cpu" { s=""; for (i=2; i<=NF && i<=11; i++) s=s" "$i; print "@@CPU -" s }
    $1 == "ctxt" { print "@@CTXT " $2 }
    $1 == "processes" { print "@@FORKS " $2 }
  ' /proc/stat
  awk '/^(MemTotal|MemFree|MemAvailable|Buffers|Cached|SReclaimable|Shmem|SwapTotal|SwapFree|Dirty):/ { k=$1; sub(/:$/, "", k); print "@@MEM " k " " $2 }' /proc/meminfo
  awk '{ print "@@LOAD " $0 }' /proc/loadavg
  awk '{ print "@@UP " $1 }' /proc/uptime
  awk '
    NR > 2 {
      line=$0; sub(/^[ \\t]+/, "", line); i=index(line, ":")
      if (i < 1) next
      name=substr(line, 1, i-1); rest=substr(line, i+1); sub(/^[ \\t]+/, "", rest)
      if (name == "lo") next
      split(rest, b, /[ \\t]+/)
      print "@@NET " name " " b[1] " " b[2] " " b[3] " " b[4] " " b[9] " " b[10] " " b[11] " " b[12]
    }
  ' /proc/net/dev
  awk 'FNR > 1 && $4 == "01" { c++ } END { print "@@TCP " c+0 }' /proc/net/tcp /proc/net/tcp6 2>/dev/null
  awk '$3 ~ /^(sd[a-z]+|vd[a-z]+|xvd[a-z]+|hd[a-z]+|nvme[0-9]+n[0-9]+|mmcblk[0-9]+|dasd[a-z]+)$/ { print "@@DISKIO " $3 " " $6 " " $10 " " $13 " " $12 }' /proc/diskstats
  df -Pm / 2>/dev/null | awk 'NR == 2 { print "@@DISK / " $3 " " $2 }'
  for f in /sys/class/thermal/thermal_zone*/temp /sys/class/hwmon/hwmon*/temp*_input; do
    [ -r "$f" ] || continue
    v=$(cat "$f" 2>/dev/null)
    case "$v" in ''|*[!0-9]*) continue ;; esac
    if [ "$v" -ge 1000 ] && [ "$v" -le 150000 ]; then echo "@@TEMP $v"; break; fi
  done
  if [ $((n % 3)) -eq 1 ]; then
    ps -eo pid=,user=,pcpu=,pmem=,rss=,comm= --sort=-pcpu 2>/dev/null | head -n 8 | awk '$6 != "ps" { print "@@TOP " $0 }'
  fi
  echo "@@END"
  sleep 1
done`

/**
 * 远端一次性详情采集脚本：输出 @@KEY value 行（同名 KEY 可重复表示列表），以 @@DONE 结束。
 * 所有命令都允许失败，缺失的工具会静默跳过。
 */
export const DETAILS_SCRIPT = `LC_ALL=C; export LC_ALL
p() { echo "@@$1 $2"; }
p HOSTNAME "$(hostname 2>/dev/null || cat /proc/sys/kernel/hostname 2>/dev/null)"
if [ -r /etc/os-release ]; then
  while IFS='=' read -r k v; do
    v=\${v#\\"}; v=\${v%\\"}
    case "$k" in PRETTY_NAME|NAME|VERSION|VERSION_ID|VERSION_CODENAME|ID) p "OS_$k" "$v" ;; esac
  done < /etc/os-release
fi
p KERNEL "$(uname -r 2>/dev/null)"
p KERNEL_BUILD "$(uname -v 2>/dev/null)"
p ARCH "$(uname -m 2>/dev/null)"
p VIRT "$(systemd-detect-virt 2>/dev/null || echo unknown)"
for f in sys_vendor product_name bios_version; do
  v=$(cat /sys/class/dmi/id/$f 2>/dev/null) && [ -n "$v" ] && p "DMI_$f" "$v"
done
p THREADS "$(getconf _NPROCESSORS_ONLN 2>/dev/null || nproc 2>/dev/null)"
awk -F: '
  function trim(s) { sub(/^[ \\t]+/, "", s); sub(/[ \\t]+$/, "", s); return s }
  $1 ~ /^model name/ && !model { model = trim(substr($0, index($0, ":") + 1)) }
  $1 ~ /^cpu MHz/ && !mhz { mhz = trim(substr($0, index($0, ":") + 1)) }
  $1 ~ /^cache size/ && !cache { cache = trim(substr($0, index($0, ":") + 1)) }
  $1 ~ /^physical id/ { pid = trim(substr($0, index($0, ":") + 1)) }
  $1 ~ /^core id/ { cid = trim(substr($0, index($0, ":") + 1)); cores[pid ":" cid] = 1 }
  $1 ~ /^cpu cores/ && !cpc { cpc = trim(substr($0, index($0, ":") + 1)) }
  $1 ~ /^flags/ && !flags { flags = trim(substr($0, index($0, ":") + 1)) }
  END {
    print "@@CPU_MODEL " model
    print "@@CPU_MHZ " mhz
    print "@@CPU_CACHE " cache
    n = 0; for (k in cores) n++
    if (!n) n = cpc
    print "@@CPU_PHYS " n
    split("vmx svm aes avx avx2 avx512f sha_ni hypervisor", want, " ")
    out = ""
    for (i = 1; i <= 8; i++) if (index(" " flags " ", " " want[i] " ")) out = out (out == "" ? "" : " ") want[i]
    print "@@CPU_FLAGS " out
  }' /proc/cpuinfo
for f in cpuinfo_max_freq scaling_governor; do
  v=$(cat /sys/devices/system/cpu/cpu0/cpufreq/$f 2>/dev/null) && [ -n "$v" ] && p "CPU_$f" "$v"
done
awk '/^(MemTotal|MemFree|MemAvailable|Buffers|Cached|SReclaimable|Shmem|SwapTotal|SwapFree):/ { k=$1; sub(/:$/, "", k); print "@@MEM " k " " $2 }' /proc/meminfo
df -PkT 2>/dev/null | awk 'NR > 1 && $2 != "tmpfs" && $2 != "devtmpfs" && $2 != "squashfs" && $2 != "efivarfs" && $2 != "iso9660" { print "@@DF " $0 }' | head -n 30
df -Pi / 2>/dev/null | awk 'NR == 2 { print "@@INODES " $3 " " $2 }'
lsblk -b -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT,MODEL -P 2>/dev/null | head -n 40 | awk '{ print "@@BLK " $0 }'
ip -o addr show 2>/dev/null | head -n 40 | awk '{ print "@@IP " $0 }'
ip -o link show 2>/dev/null | head -n 40 | awk '{ print "@@LINK " $0 }'
for d in /sys/class/net/*; do
  [ -r "$d/speed" ] || continue
  v=$(cat "$d/speed" 2>/dev/null)
  case "$v" in ''|*[!0-9]*) continue ;; esac
  [ "$v" -gt 0 ] && echo "@@LINKSPEED \${d##*/} $v"
done
ip route show default 2>/dev/null | head -n 3 | awk '{ print "@@ROUTE " $0 }'
awk '/^nameserver[ \\t]/ { print "@@DNS " $2 }' /etc/resolv.conf 2>/dev/null | head -n 6
resolvectl dns 2>/dev/null | head -n 6 | awk '{ print "@@DNSLINK " $0 }'
p PUBIP "$( (curl -4 -sS --max-time 4 https://api.ipify.org 2>/dev/null || curl -4 -sS --max-time 4 https://ifconfig.me/ip 2>/dev/null || wget -4 -qO- --timeout=4 https://api.ipify.org 2>/dev/null) | head -n 1 | tr -d " \\r\\n")"
p TZ "$(timedatectl show -p Timezone --value 2>/dev/null || cat /etc/timezone 2>/dev/null)"
p NTP "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)"
p REMOTE_TIME "$(date '+%Y-%m-%d %H:%M:%S %z' 2>/dev/null)"
p BOOT_TIME "$(uptime -s 2>/dev/null || who -b 2>/dev/null | tr -s ' ')"
who 2>/dev/null | head -n 8 | awk '{ print "@@WHO " $0 }'
(ss -lntupH 2>/dev/null || ss -lntup 2>/dev/null | tail -n +2) | head -n 80 | awk '{ print "@@SS " $0 }'
ps -eo pid=,user=,pcpu=,pmem=,rss=,comm= --sort=-pcpu 2>/dev/null | head -n 8 | awk '$6 != "ps" { print "@@TOPC " $0 }'
ps -eo pid=,user=,pcpu=,pmem=,rss=,comm= --sort=-rss 2>/dev/null | head -n 8 | awk '$6 != "ps" { print "@@TOPM " $0 }'
systemctl --failed --no-legend --plain 2>/dev/null | head -n 12 | awk '{ print "@@FAILED " $1 }'
for s in ufw firewalld nftables iptables; do
  st=$(systemctl is-active $s 2>/dev/null)
  [ -n "$st" ] && echo "@@FW $s $st"
done
p SELINUX "$(getenforce 2>/dev/null)"
[ -r /sys/module/apparmor/parameters/enabled ] && p APPARMOR "$(cat /sys/module/apparmor/parameters/enabled 2>/dev/null)"
if command -v dpkg-query >/dev/null 2>&1; then
  p PKGMGR apt
  p PKGS "$(dpkg-query -W -f='\${Status}\\n' 2>/dev/null | grep -c '^install ok installed')"
elif command -v rpm >/dev/null 2>&1; then
  p PKGMGR rpm
  p PKGS "$(rpm -qa 2>/dev/null | wc -l | tr -d ' ')"
elif command -v apk >/dev/null 2>&1; then
  p PKGMGR apk
  p PKGS "$(apk info 2>/dev/null | wc -l | tr -d ' ')"
fi
[ -f /var/run/reboot-required ] && p REBOOT yes
p USER "$(id -un 2>/dev/null)"
p UID "$(id -u 2>/dev/null)"
p GROUPS "$(id -Gn 2>/dev/null)"
p SHELL "\${SHELL:-$(getent passwd "$(id -u)" 2>/dev/null | cut -d: -f7)}"
p HOME "$HOME"
if sudo -n true 2>/dev/null; then p SUDO yes; else p SUDO no; fi
p SVC "$(systemctl is-active ${REMOTE_SERVICE} 2>/dev/null)"
p AV "$(${REMOTE_BIN} version 2>/dev/null | head -n 1)"
echo "@@DONE"`

/* ------------------------------ 实时采样解析与计算 ------------------------------ */

export interface LiveNetRaw {
  name: string
  rxBytes: number
  rxPackets: number
  rxErrs: number
  rxDrops: number
  txBytes: number
  txPackets: number
  txErrs: number
  txDrops: number
}

export interface LiveDiskIoRaw {
  name: string
  sectorsRead: number
  sectorsWritten: number
  msIo: number
}

export interface LiveRaw {
  epoch?: number
  cpu?: number[]
  cores: Record<number, number[]>
  ctxt?: number
  forks?: number
  procCount?: number
  mem: Record<string, number>
  load: number[]
  procsRunning?: number
  procsTotal?: number
  uptimeSec?: number
  net: LiveNetRaw[]
  tcpEstablished?: number
  diskIo: LiveDiskIoRaw[]
  diskUsedMb?: number
  diskTotalMb?: number
  tempMilliC?: number
  top?: ServerProcess[]
}

function toNum(v: string | undefined): number | undefined {
  if (v === undefined || v === '') return undefined
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}

/** 解析一次实时采样块（@@KEY value 行数组） */
export function parseLiveBlock(lines: string[]): LiveRaw | null {
  const raw: LiveRaw = { cores: {}, mem: {}, load: [], net: [], diskIo: [] }
  let seen = false
  for (const line of lines) {
    if (!line.startsWith('@@')) continue
    const sp = line.indexOf(' ')
    const key = sp < 0 ? line.slice(2) : line.slice(2, sp)
    const rest = sp < 0 ? '' : line.slice(sp + 1).trim()
    const parts = rest ? rest.split(/\s+/) : []
    switch (key) {
      case 'BEGIN':
        raw.epoch = toNum(parts[0])
        break
      case 'PROC':
        raw.procCount = toNum(parts[0])
        break
      case 'CPU': {
        const nums = parts.slice(1).map(Number).filter((n) => Number.isFinite(n))
        if (parts[0] === '-' && nums.length >= 4) {
          raw.cpu = nums
          seen = true
        } else if (/^\d+$/.test(parts[0] || '') && nums.length >= 4) {
          raw.cores[Number(parts[0])] = nums
          seen = true
        }
        break
      }
      case 'CTXT':
        raw.ctxt = toNum(parts[0])
        break
      case 'FORKS':
        raw.forks = toNum(parts[0])
        break
      case 'MEM': {
        const v = toNum(parts[1])
        if (parts[0] && v !== undefined) raw.mem[parts[0]] = v
        break
      }
      case 'LOAD': {
        raw.load = parts.slice(0, 3).map(Number).filter((n) => Number.isFinite(n))
        const run = parts[3]?.split('/')
        if (run && run.length === 2) {
          raw.procsRunning = toNum(run[0])
          raw.procsTotal = toNum(run[1])
        }
        break
      }
      case 'UP':
        raw.uptimeSec = toNum(parts[0])
        break
      case 'NET':
        if (parts.length >= 9) {
          raw.net.push({
            name: parts[0],
            rxBytes: Number(parts[1]) || 0,
            rxPackets: Number(parts[2]) || 0,
            rxErrs: Number(parts[3]) || 0,
            rxDrops: Number(parts[4]) || 0,
            txBytes: Number(parts[5]) || 0,
            txPackets: Number(parts[6]) || 0,
            txErrs: Number(parts[7]) || 0,
            txDrops: Number(parts[8]) || 0
          })
        }
        break
      case 'TCP':
        raw.tcpEstablished = toNum(parts[0])
        break
      case 'DISKIO':
        if (parts.length >= 5) {
          raw.diskIo.push({
            name: parts[0],
            sectorsRead: Number(parts[1]) || 0,
            sectorsWritten: Number(parts[2]) || 0,
            msIo: Number(parts[3]) || 0
          })
        }
        break
      case 'DISK':
        if (parts[0] === '/' && parts.length >= 3) {
          raw.diskUsedMb = toNum(parts[1])
          raw.diskTotalMb = toNum(parts[2])
        }
        break
      case 'TEMP': {
        const v = toNum(parts[0])
        if (v !== undefined && v >= 1000 && v <= 150000) raw.tempMilliC = v
        break
      }
      case 'TOP': {
        const p = parsePsLine(rest)
        if (p) (raw.top ||= []).push(p)
        break
      }
    }
  }
  return seen ? raw : null
}

const VIRTUAL_IFACE = /^(lo$|docker|veth|br[-0-9]|virbr|cni|flannel|cali|kube|vxlan|tun|tap|wg|tailscale|zt|podman|dummy)/

/** 根据相邻两次累计计数计算 CPU、内存、磁盘与网络速率 */
export function computeLiveSample(
  prev: LiveRaw | null,
  prevAt: number | null,
  cur: LiveRaw,
  now: number,
  opts: { latencyMs?: number; top?: ServerProcess[] } = {}
): LiveSample {
  const dtUptime = prev && prev.uptimeSec !== undefined && cur.uptimeSec !== undefined ? cur.uptimeSec - prev.uptimeSec : NaN
  const dtWall = prevAt ? (now - prevAt) / 1000 : NaN
  const dt = Number.isFinite(dtUptime) && dtUptime > 0 ? dtUptime : dtWall
  const valid = Boolean(prev) && Number.isFinite(dt) && dt >= 0.1 && dt <= 60

  const mem = cur.mem
  const totalKb = mem.MemTotal
  const availKb =
    mem.MemAvailable ?? (mem.MemFree !== undefined ? mem.MemFree + (mem.Buffers || 0) + (mem.Cached || 0) + (mem.SReclaimable || 0) : undefined)
  const memTotalMb = Math.round((totalKb || 0) / 1024)
  const memUsedMb = totalKb !== undefined ? Math.round(Math.max(0, totalKb - (availKb ?? totalKb)) / 1024) : 0
  const mb = (kb?: number): number | undefined => (kb === undefined ? undefined : Math.round(kb / 1024))

  const sample: LiveSample = {
    t: now,
    cpu: valid ? cpuBusy(prev!.cpu, cur.cpu) : null,
    cores: [],
    load: cur.load,
    procsRunning: cur.procsRunning,
    procsTotal: cur.procsTotal,
    procCount: cur.procCount,
    uptimeSec: cur.uptimeSec ?? 0,
    memTotalMb,
    memUsedMb,
    memAvailMb: mb(availKb),
    memFreeMb: mb(mem.MemFree),
    buffersMb: mb(mem.Buffers),
    cachedMb: mem.Cached !== undefined || mem.SReclaimable !== undefined ? mb((mem.Cached || 0) + (mem.SReclaimable || 0)) : undefined,
    swapTotalMb: mb(mem.SwapTotal),
    swapUsedMb: mem.SwapTotal !== undefined && mem.SwapFree !== undefined ? mb(Math.max(0, mem.SwapTotal - mem.SwapFree)) : undefined,
    diskUsedMb: cur.diskUsedMb,
    diskTotalMb: cur.diskTotalMb,
    tcpEstablished: cur.tcpEstablished,
    tempC: cur.tempMilliC !== undefined ? Math.round(cur.tempMilliC / 100) / 10 : undefined,
    top: opts.top,
    latencyMs: opts.latencyMs
  }

  if (valid) {
    const coreIdx = Object.keys(cur.cores)
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= 0)
      .sort((a, b) => a - b)
    for (const idx of coreIdx) {
      const v = cpuBusy(prev!.cores[idx], cur.cores[idx])
      if (v !== null) sample.cores.push(Math.round(v * 10) / 10)
    }

    const prevIo = new Map(prev!.diskIo.map((d) => [d.name, d]))
    let readB = 0
    let writeB = 0
    let busyMs = 0
    for (const d of cur.diskIo) {
      const p = prevIo.get(d.name)
      if (!p) continue
      readB += Math.max(0, d.sectorsRead - p.sectorsRead) * 512
      writeB += Math.max(0, d.sectorsWritten - p.sectorsWritten) * 512
      busyMs += Math.max(0, d.msIo - p.msIo)
    }
    if (cur.diskIo.length) {
      sample.diskReadBps = Math.round(readB / dt)
      sample.diskWriteBps = Math.round(writeB / dt)
      sample.diskUtilPct = Math.min(100, Math.round((busyMs / (dt * 1000)) * 1000) / 10)
    }

    const prevNet = new Map(prev!.net.map((n) => [n.name, n]))
    const ifaces: LiveNetIface[] = []
    let rxB = 0
    let txB = 0
    let rxP = 0
    let txP = 0
    let matched = 0
    for (const n of cur.net) {
      const p = prevNet.get(n.name)
      if (!p) continue
      matched++
      const rxBps = Math.max(0, n.rxBytes - p.rxBytes) / dt
      const txBps = Math.max(0, n.txBytes - p.txBytes) / dt
      if (VIRTUAL_IFACE.test(n.name)) continue
      rxB += rxBps
      txB += txBps
      rxP += Math.max(0, n.rxPackets - p.rxPackets) / dt
      txP += Math.max(0, n.txPackets - p.txPackets) / dt
      if (ifaces.length < 8) ifaces.push({ name: n.name, rxBps: Math.round(rxBps), txBps: Math.round(txBps) })
    }
    if (matched > 0) {
      sample.netRxBps = Math.round(rxB)
      sample.netTxBps = Math.round(txB)
      sample.netRxPps = Math.round(rxP)
      sample.netTxPps = Math.round(txP)
      sample.netIfaces = ifaces
    }
  }
  return sample
}

/** CPU 忙碌占比：字段为 user nice system idle iowait irq softirq steal [guest guest_nice] */
function cpuBusy(prev: number[] | undefined, cur: number[] | undefined): number | null {
  if (!prev || !cur) return null
  const n = Math.min(Math.max(prev.length, cur.length), 8)
  let total = 0
  let idle = 0
  for (let i = 0; i < n; i++) {
    const d = (cur[i] || 0) - (prev[i] || 0)
    if (d < 0) return null
    total += d
    if (i === 3 || i === 4) idle += d
  }
  if (total <= 0) return null
  return Math.max(0, Math.min(100, (1 - idle / total) * 100))
}

/* ------------------------------ 详情解析 ------------------------------ */

export function parsePsLine(line: string): ServerProcess | null {
  const m = line.trim().match(/^(\d+)\s+(\S+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(.+)$/)
  if (!m) return null
  return {
    pid: Number(m[1]),
    user: m[2],
    cpu: Number(m[3]) || 0,
    mem: Number(m[4]) || 0,
    rssKb: Number(m[5]) || 0,
    command: m[6].trim()
  }
}

export function parseDfLine(line: string): ServerDisk | null {
  const parts = line.trim().split(/\s+/)
  if (parts.length < 7) return null
  const sizeKb = Number(parts[2])
  const usedKb = Number(parts[3])
  const availKb = Number(parts[4])
  if (!Number.isFinite(sizeKb) || !Number.isFinite(usedKb)) return null
  const cap = parts[5].match(/^(\d+)%?$/)
  const usePct = cap ? Number(cap[1]) : sizeKb > 0 ? Math.round((usedKb / sizeKb) * 100) : 0
  return {
    device: parts[0],
    type: parts[1],
    sizeKb,
    usedKb,
    availKb: Number.isFinite(availKb) ? availKb : Math.max(0, sizeKb - usedKb),
    usePct,
    mount: parts.slice(6).join(' ')
  }
}

export function parseBlkLine(line: string): ServerBlockDevice | null {
  const kv: Record<string, string> = {}
  for (const m of line.matchAll(/([A-Z]+)="([^"]*)"/g)) kv[m[1]] = m[2]
  if (!kv.NAME) return null
  const size = Number(kv.SIZE)
  return {
    name: kv.NAME,
    sizeBytes: Number.isFinite(size) && kv.SIZE !== '' ? size : undefined,
    type: kv.TYPE || undefined,
    fstype: kv.FSTYPE || undefined,
    mount: kv.MOUNTPOINT || undefined,
    model: kv.MODEL || undefined
  }
}

export function parseSsLine(line: string): ServerListening | null {
  const parts = line.trim().split(/\s+/)
  if (parts.length < 6) return null
  const proto = parts[0].toLowerCase()
  if (!proto.startsWith('tcp') && !proto.startsWith('udp')) return null
  const local = parts[4]
  const idx = local.lastIndexOf(':')
  if (idx < 0) return null
  const port = Number(local.slice(idx + 1))
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return null
  const address = local.slice(0, idx).replace(/%.*$/, '').replace(/^\[|\]$/g, '') || '*'
  const proc = line.match(/users:\(\("([^"]+)",pid=(\d+)/)
  return {
    proto: proto.startsWith('tcp') ? 'tcp' : 'udp',
    address,
    port,
    process: proc?.[1],
    pid: proc ? Number(proc[2]) : undefined
  }
}

export function parseWhoLine(line: string): ServerLogin | null {
  const m = line.trim().match(/^(\S+)\s+(\S+)\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\s*(?:\((.*)\))?/)
  if (!m) return null
  return { name: m[1], tty: m[2], since: m[3], from: m[4] || undefined }
}

/** 解析详情采集脚本的输出 */
export function parseServerDetails(stdout: string, collectedAt: number): ServerDetails {
  const single: Record<string, string> = {}
  const list: Record<string, string[]> = {}
  const push = (key: string, value: string): void => {
    if (value === '') return
    ;(list[key] ||= []).push(value)
    if (!(key in single)) single[key] = value
  }
  for (const raw of stdout.split(/\r?\n/)) {
    if (!raw.startsWith('@@')) continue
    const sp = raw.indexOf(' ')
    const key = sp < 0 ? raw.slice(2) : raw.slice(2, sp)
    const value = sp < 0 ? '' : raw.slice(sp + 1).trim()
    if (key === 'DONE') break
    push(key, value)
  }
  const num = (key: string): number | undefined => {
    const v = Number(single[key])
    return single[key] !== undefined && Number.isFinite(v) ? v : undefined
  }
  const d: ServerDetails = { collectedAt }
  d.hostname = single.HOSTNAME || undefined
  d.osName = single.OS_PRETTY_NAME || undefined
  d.osId = single.OS_ID || undefined
  d.osVersion = single.OS_VERSION || undefined
  d.osVersionId = single.OS_VERSION_ID || undefined
  d.osCodename = single.OS_VERSION_CODENAME || undefined
  d.kernel = single.KERNEL || undefined
  d.kernelBuild = single.KERNEL_BUILD || undefined
  d.arch = single.ARCH || undefined
  d.virtualization = single.VIRT || undefined
  d.dmiVendor = single.DMI_sys_vendor || undefined
  d.dmiProduct = single.DMI_product_name || undefined
  d.dmiBios = single.DMI_bios_version || undefined

  const cpu: ServerCpuDetails = {}
  if (single.CPU_MODEL) cpu.model = single.CPU_MODEL
  if (num('CPU_MHZ') !== undefined) cpu.mhz = Math.round(num('CPU_MHZ')!)
  if (num('CPU_cpuinfo_max_freq') !== undefined) cpu.maxMhz = Math.round(num('CPU_cpuinfo_max_freq')! / 1000)
  if (single.CPU_CACHE) cpu.cache = single.CPU_CACHE
  if (num('CPU_PHYS')) cpu.physicalCores = num('CPU_PHYS')
  if (num('THREADS')) cpu.threads = num('THREADS')
  if (single.CPU_scaling_governor) cpu.governor = single.CPU_scaling_governor
  if (single.CPU_FLAGS) cpu.flags = single.CPU_FLAGS.split(/\s+/).filter(Boolean)
  if (Object.keys(cpu).length) d.cpu = cpu

  const memory: ServerMemoryDetails = {}
  const memKb = (key: string): number | undefined => {
    const hit = (list.MEM || []).find((l) => l.startsWith(key + ' '))
    const v = hit ? Number(hit.split(/\s+/)[1]) : NaN
    return Number.isFinite(v) ? v : undefined
  }
  memory.totalKb = memKb('MemTotal')
  memory.freeKb = memKb('MemFree')
  memory.buffersKb = memKb('Buffers')
  memory.swapTotalKb = memKb('SwapTotal')
  memory.swapFreeKb = memKb('SwapFree')
  const cached = memKb('Cached')
  const sreclaim = memKb('SReclaimable')
  if (cached !== undefined) memory.cachedKb = cached + (sreclaim || 0)
  const avail = memKb('MemAvailable')
  memory.availableKb =
    avail ?? (memory.freeKb !== undefined ? memory.freeKb + (memory.buffersKb || 0) + (memory.cachedKb || 0) : undefined)
  if (Object.values(memory).some((v) => v !== undefined)) d.memory = memory

  const disks = (list.DF || []).map(parseDfLine).filter((x): x is ServerDisk => Boolean(x))
  if (disks.length) d.disks = disks
  const inodeParts = (list.INODES?.[0] || '').split(/\s+/).map(Number)
  if (inodeParts.length === 2 && inodeParts.every(Number.isFinite)) d.inodes = { used: inodeParts[0], total: inodeParts[1] }
  const blocks = (list.BLK || []).map(parseBlkLine).filter((x): x is ServerBlockDevice => Boolean(x))
  if (blocks.length) d.blockDevices = blocks

  // 网卡：先取 link（状态、MAC、MTU），再合并地址与速率
  const ifaces = new Map<string, ServerNetIface>()
  const order: string[] = []
  const ensure = (name: string): ServerNetIface => {
    let it = ifaces.get(name)
    if (!it) {
      it = { name, addresses: [] }
      ifaces.set(name, it)
      order.push(name)
    }
    return it
  }
  for (const line of list.LINK || []) {
    const m = line.match(/^\d+:\s+([^:@\s]+)(?:@\S+)?:\s+<([^>]*)>\s+mtu\s+(\d+)\b.*?\bstate\s+(\S+)/)
    if (!m) continue
    const name = m[1]
    if (name === 'lo') continue
    const it = ensure(name)
    it.state = m[4]
    it.mtu = Number(m[3])
    const mac = line.match(/\blink\/(\S+)\s+([0-9a-fA-F]{2}(?::[0-9a-fA-F]{2}){5})/)
    if (mac && mac[1] === 'ether') it.mac = mac[2].toLowerCase()
  }
  for (const line of list.IP || []) {
    const m = line.match(/^\d+:\s+(\S+)\s+(inet6?)\s+(\S+)\s+.*?\bscope\s+(\S+)/)
    if (!m) continue
    const name = m[1].replace(/@.*$/, '')
    if (name === 'lo') continue
    ensure(name).addresses.push(m[3])
  }
  for (const line of list.LINKSPEED || []) {
    const [name, speed] = line.split(/\s+/)
    const it = ifaces.get(name)
    if (it && Number(speed) > 0) it.speedMbps = Number(speed)
  }
  const visible = order.filter((n) => !/^(veth|docker|br[-0-9]|virbr|cni|flannel|cali|kube|vxlan)/.test(n)).slice(0, 8)
  if (visible.length) d.interfaces = visible.map((n) => ifaces.get(n)!)

  for (const line of list.ROUTE || []) {
    const via = line.match(/\bvia\s+(\S+)/)
    const dev = line.match(/\bdev\s+(\S+)/)
    if (via && !d.gateway) d.gateway = via[1]
    if (dev && !d.gatewayDev) d.gatewayDev = dev[1]
  }
  const dns: string[] = []
  for (const line of list.DNSLINK || []) {
    // 例：Link 2 (ens3): 38.49.54.1
    const m = line.match(/\):\s*(.+)$/)
    if (!m) continue
    for (const s of m[1].trim().split(/\s+/)) if (s && !dns.includes(s)) dns.push(s)
  }
  if (!dns.length) for (const s of list.DNS || []) if (s && !dns.includes(s)) dns.push(s)
  if (dns.length) d.dns = dns
  const pub = single.PUBIP || ''
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(pub)) d.publicIp = pub
  d.timezone = single.TZ || undefined
  if (single.NTP === 'yes') d.ntpSync = true
  else if (single.NTP === 'no') d.ntpSync = false
  d.remoteTime = single.REMOTE_TIME || undefined
  d.bootTime = single.BOOT_TIME || undefined

  const listening = (list.SS || []).map(parseSsLine).filter((x): x is ServerListening => Boolean(x))
  if (listening.length) d.listening = listening
  const topCpu = (list.TOPC || []).map(parsePsLine).filter((x): x is ServerProcess => Boolean(x))
  if (topCpu.length) d.topCpu = topCpu
  const topMem = (list.TOPM || []).map(parsePsLine).filter((x): x is ServerProcess => Boolean(x))
  if (topMem.length) d.topMem = topMem
  const users = (list.WHO || []).map(parseWhoLine).filter((x): x is ServerLogin => Boolean(x))
  if (users.length) d.users = users
  if (list.FAILED?.length) d.failedUnits = list.FAILED
  const fw = (list.FW || []).map((l) => l.split(/\s+/)).filter((p) => p[1] === 'active').map((p) => p[0])
  if (fw.length) d.firewall = fw
  d.selinux = single.SELINUX || undefined
  if (single.APPARMOR) d.apparmor = /^y/i.test(single.APPARMOR)
  d.packageManager = single.PKGMGR || undefined
  if (num('PKGS') !== undefined) d.packageCount = num('PKGS')
  if (single.REBOOT === 'yes') d.rebootRequired = true
  d.sshUser = single.USER || undefined
  if (num('UID') !== undefined) d.sshUid = num('UID')
  if (single.GROUPS) d.sshGroups = single.GROUPS.split(/\s+/).filter(Boolean)
  d.sshShell = single.SHELL || undefined
  d.sshHome = single.HOME || undefined
  if (single.SUDO === 'yes') d.sudo = true
  else if (single.SUDO === 'no') d.sudo = false
  if (single.SVC) d.serviceActive = single.SVC === 'active'
  if (single.AV) d.coreVersion = single.AV.replace(/^sing-box version\s*/i, '').trim() || undefined
  return d
}

/** 把详情里的基础指标合并进 ServerInfo（用于持久化与卡片展示） */
export function applyDetailsToInfo(info: ServerInfo, details: ServerDetails): ServerInfo {
  const out: ServerInfo = { ...info, details }
  if (details.osName) out.os = details.osName
  if (details.kernel) out.kernel = details.kernel
  if (details.arch) out.arch = details.arch
  if (details.cpu?.model) out.cpuModel = details.cpu.model
  if (details.cpu?.threads) out.cpuCores = details.cpu.threads
  const m = details.memory
  if (m?.totalKb) {
    out.memTotalMb = Math.round(m.totalKb / 1024)
    if (m.availableKb !== undefined) out.memUsedMb = Math.max(0, Math.round((m.totalKb - m.availableKb) / 1024))
  }
  const root = details.disks?.find((x) => x.mount === '/')
  if (root) {
    out.diskTotalMb = root.sizeKb
    out.diskUsedMb = root.usedKb
  }
  if (details.sshUid !== undefined) out.uid = details.sshUid
  if (details.serviceActive !== undefined) out.serviceActive = details.serviceActive
  if (details.coreVersion) out.coreVersion = details.coreVersion
  return out
}
