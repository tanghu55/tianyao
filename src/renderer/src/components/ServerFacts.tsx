import type { JSX, ReactNode } from 'react'
import { AlertTriangle, Info, ShieldCheck } from 'lucide-react'
import type { ServerDetails, ServerInfo } from '@shared/types'
import { cls, fmtBytes, fmtDateTime, fmtDuration } from '../lib/format'
import { Banner } from './ui'

const MB = 1024 * 1024

function pct(used?: number, total?: number): number | null {
  if (used === undefined || !total) return null
  return Math.max(0, Math.min(100, (used / total) * 100))
}

function num(n?: number): string {
  return n === undefined || !Number.isFinite(n) ? '—' : n.toLocaleString('en-US')
}

function kbBytes(kb?: number): string {
  return kb === undefined ? '—' : fmtBytes(kb * 1024)
}

function virtLabel(v?: string): string {
  if (!v) return '—'
  const map: Record<string, string> = {
    none: '物理机',
    kvm: 'KVM',
    qemu: 'QEMU',
    vmware: 'VMware',
    microsoft: 'Hyper-V',
    xen: 'Xen',
    oracle: 'VirtualBox',
    amazon: 'Amazon EC2',
    google: 'Google Cloud',
    docker: 'Docker 容器',
    lxc: 'LXC 容器',
    'lxc-libvirt': 'LXC 容器',
    'systemd-nspawn': 'systemd-nspawn 容器',
    'container-other': '容器',
    openvz: 'OpenVZ',
    uml: 'User-mode Linux',
    parallels: 'Parallels',
    bhyve: 'bhyve',
    apple: 'Apple 虚拟化',
    wsl: 'WSL',
    unknown: '未知'
  }
  return map[v] ?? v.toUpperCase()
}

function flagLabel(flag: string): string {
  const map: Record<string, string> = {
    vmx: 'VT-x',
    svm: 'AMD-V',
    aes: 'AES-NI',
    avx: 'AVX',
    avx2: 'AVX2',
    avx512f: 'AVX-512',
    sha_ni: 'SHA-NI',
    hypervisor: '虚拟化'
  }
  return map[flag] ?? flag
}

function Kv(props: { label: string; value: ReactNode; mono?: boolean; span?: boolean; title?: string }): JSX.Element {
  const title = props.title ?? (typeof props.value === 'string' ? props.value : undefined)
  return (
    <div className={cls('kv', props.span && 'kv-span')}>
      <span>{props.label}</span>
      <b className={cls(props.mono && 'mono')} title={title}>
        {props.value}
      </b>
    </div>
  )
}

function FactsSection(props: { title: string; sub?: string; right?: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <div className="detail-section">
      <div className="detail-section-head">
        <div>
          <div className="detail-section-title">{props.title}</div>
          {props.sub && <div className="detail-section-sub">{props.sub}</div>}
        </div>
        {props.right}
      </div>
      {props.children}
    </div>
  )
}

function UseCell(props: { value: number | null }): JSX.Element {
  const v = props.value
  return (
    <span className="use-cell">
      <span className="use-bar" role="presentation">
        <i style={{ width: `${v === null ? 0 : v}%` }} />
      </span>
      <b className="mono">{v === null ? '—' : `${Math.round(v)}%`}</b>
    </span>
  )
}

function ProcessTable(props: { rows: NonNullable<ServerDetails['topMem']> }): JSX.Element {
  return (
    <div className="table-wrap">
      <table className="fact-table">
        <thead>
          <tr>
            <th className="num">PID</th>
            <th>进程</th>
            <th>用户</th>
            <th className="num">CPU</th>
            <th className="num">内存</th>
            <th className="num">RSS</th>
          </tr>
        </thead>
        <tbody>
          {props.rows.map((p) => (
            <tr key={`${p.pid}-${p.command}`}>
              <td className="num mono dim">{p.pid}</td>
              <td className="mono">{p.command}</td>
              <td>{p.user}</td>
              <td className="num mono">{p.cpu.toFixed(1)}%</td>
              <td className="num mono">{p.mem.toFixed(1)}%</td>
              <td className="num mono">{fmtBytes(p.rssKb * 1024)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** 服务器详情中的完整系统信息：硬件、内存、磁盘、网络、进程、系统服务 */
export function ServerFacts(props: { info?: ServerInfo }): JSX.Element {
  const { info } = props
  const d = info?.details
  if (!d) {
    return (
      <FactsSection title="硬件与系统" sub="尚未采集完整系统信息">
        <Banner tone="info" icon={<Info size={16} />}>
          连接服务器后会自动采集完整的系统详情（硬件、磁盘、网络、进程与服务）；也可以点击右上角的刷新按钮立即重新检测。
        </Banner>
        {info?.os && (
          <div className="kv-grid">
            <Kv label="操作系统" value={info.os} />
            <Kv label="内核版本" value={info.kernel || '—'} mono />
            <Kv label="系统架构" value={info.arch || '—'} mono />
            <Kv label="处理器" value={info.cpuModel || '—'} title={info.cpuModel} />
            <Kv label="逻辑核心" value={info.cpuCores !== undefined ? `${info.cpuCores} 核` : '—'} />
            <Kv label="内存总量" value={info.memTotalMb ? fmtBytes(info.memTotalMb * MB) : '—'} />
            <Kv label="根分区容量" value={info.diskTotalMb ? fmtBytes(info.diskTotalMb * MB) : '—'} />
            <Kv label="运行时间" value={info.uptimeSec !== undefined ? fmtDuration(info.uptimeSec) : '—'} />
          </div>
        )}
      </FactsSection>
    )
  }

  const cpu = d.cpu
  const mem = d.memory
  const memUsedKb = mem?.totalKb !== undefined && mem?.availableKb !== undefined ? Math.max(0, mem.totalKb - mem.availableKb) : undefined
  const swapUsedKb = mem?.swapTotalKb !== undefined && mem?.swapFreeKb !== undefined ? Math.max(0, mem.swapTotalKb - mem.swapFreeKb) : undefined
  const disks = d.disks || []
  const blocks = (d.blockDevices || []).filter((b) => b.type && !/^(rom|loop)$/.test(b.type))
  const ifaces = d.interfaces || []
  const listening = [...(d.listening || [])].sort((a, b) => a.port - b.port || a.proto.localeCompare(b.proto))
  const inodePct = d.inodes && d.inodes.total ? (d.inodes.used / d.inodes.total) * 100 : null
  const uptimeSec = info?.uptimeSec
  const firewallLabel = d.firewall?.length
    ? `${d.firewall.map((f) => (f === 'ufw' ? 'UFW' : f === 'firewalld' ? 'firewalld' : f === 'nftables' ? 'nftables' : 'iptables')).join(' · ')} 已启用`
    : '未检测到启用的防火墙'

  return (
    <>
      <FactsSection
        title="硬件与系统"
        sub={`${d.osName || info?.os || 'Linux'}${d.hostname ? ` · 主机名 ${d.hostname}` : ''}${d.virtualization ? ` · ${virtLabel(d.virtualization)}` : ''}`}
        right={<span className="badge badge-muted">采集于 {fmtDateTime(d.collectedAt)}</span>}
      >
        <div className="kv-grid kv-wrap">
          <Kv label="主机名" value={d.hostname || '—'} mono />
          <Kv label="操作系统" value={d.osName || '—'} />
          <Kv label="内核版本" value={d.kernel || '—'} mono />
          <Kv label="系统架构" value={d.arch || '—'} mono />
          <Kv label="虚拟化" value={virtLabel(d.virtualization)} />
          <Kv label="主机厂商" value={d.dmiVendor || '—'} />
          <Kv label="主机型号" value={d.dmiProduct || '—'} />
          <Kv label="BIOS 版本" value={d.dmiBios || '—'} mono />
          <Kv label="时区" value={d.timezone || '—'} mono />
          <Kv label="运行时间" value={uptimeSec !== undefined ? fmtDuration(uptimeSec) : '—'} />
          <Kv label="启动时间" value={d.bootTime || '—'} mono />
          <Kv label="时间同步" value={d.ntpSync === true ? 'NTP 已同步' : d.ntpSync === false ? 'NTP 未同步' : '—'} />
        </div>

        <div className="fact-block">
          <div className="fact-block-head">
            <span>处理器</span>
            <b title={cpu?.model}>{cpu?.model || info?.cpuModel || '—'}</b>
          </div>
          <div className="kv-grid">
            <Kv label="物理核心" value={cpu?.physicalCores ? `${cpu.physicalCores} 核` : '—'} />
            <Kv label="逻辑线程" value={cpu?.threads ? `${cpu.threads} 线程` : info?.cpuCores ? `${info.cpuCores} 线程` : '—'} />
            <Kv label="当前主频" value={cpu?.mhz ? `${cpu.mhz} MHz` : '—'} mono />
            <Kv label="最大主频" value={cpu?.maxMhz ? `${cpu.maxMhz} MHz` : '—'} mono />
            <Kv label="缓存" value={cpu?.cache || '—'} mono />
            <Kv label="调度策略" value={cpu?.governor || '—'} mono />
          </div>
          {cpu?.flags?.length ? (
            <div className="flag-row">
              <span className="flag-label">指令集与特性</span>
              {cpu.flags.map((f) => (
                <span className="badge badge-muted mono" key={f}>
                  {flagLabel(f)}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <div className="fact-block">
          <div className="fact-block-head">
            <span>内存</span>
            <b className="mono">
              {memUsedKb !== undefined && mem?.totalKb !== undefined
                ? `${kbBytes(memUsedKb)} 已用 / ${kbBytes(mem.totalKb)}（${Math.round((memUsedKb / mem.totalKb) * 100)}%）`
                : '—'}
            </b>
          </div>
          <div className="kv-grid">
            <Kv label="总内存" value={kbBytes(mem?.totalKb)} mono />
            <Kv label="已用" value={kbBytes(memUsedKb)} mono />
            <Kv label="可用" value={kbBytes(mem?.availableKb)} mono />
            <Kv label="空闲" value={kbBytes(mem?.freeKb)} mono />
            <Kv label="缓冲 Buffers" value={kbBytes(mem?.buffersKb)} mono />
            <Kv label="缓存 Cached" value={kbBytes(mem?.cachedKb)} mono />
            <Kv label="Swap 总量" value={kbBytes(mem?.swapTotalKb)} mono />
            <Kv
              label="Swap 已用"
              value={swapUsedKb !== undefined && mem?.swapTotalKb ? `${kbBytes(swapUsedKb)}（${Math.round((swapUsedKb / mem.swapTotalKb) * 100)}%）` : '—'}
              mono
            />
          </div>
        </div>
      </FactsSection>

      {(disks.length > 0 || blocks.length > 0) && (
        <FactsSection
          title="磁盘与存储"
          sub={`${disks.length} 个挂载点${blocks.length ? ` · ${blocks.length} 个块设备` : ''}${inodePct !== null ? ` · 根分区 inode 已用 ${inodePct.toFixed(0)}%` : ''}`}
        >
          {disks.length > 0 && (
            <div className="table-wrap">
              <table className="fact-table">
                <thead>
                  <tr>
                    <th>挂载点</th>
                    <th>设备</th>
                    <th>文件系统</th>
                    <th className="num">容量</th>
                    <th className="num">已用</th>
                    <th className="num">可用</th>
                    <th>使用率</th>
                  </tr>
                </thead>
                <tbody>
                  {disks.map((m) => (
                    <tr key={m.mount + m.device}>
                      <td className="mono">{m.mount}</td>
                      <td className="mono dim">{m.device}</td>
                      <td>{m.type}</td>
                      <td className="num mono">{fmtBytes(m.sizeKb * 1024)}</td>
                      <td className="num mono">{fmtBytes(m.usedKb * 1024)}</td>
                      <td className="num mono">{fmtBytes(m.availKb * 1024)}</td>
                      <td>
                        <UseCell value={pct(m.usedKb, m.sizeKb)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {d.inodes && (
            <div className="fact-note mono">
              inode（/）：已用 {num(d.inodes.used)} / {num(d.inodes.total)}（{inodePct !== null ? inodePct.toFixed(1) : '—'}%）
            </div>
          )}
          {blocks.length > 0 && (
            <div className="blk-list">
              {blocks.map((b) => (
                <div className="blk-row" key={b.name}>
                  <b className="mono">{b.name}</b>
                  <span className="mono">{fmtBytes(b.sizeBytes)}</span>
                  <span className="badge badge-muted">{b.type}</span>
                  {b.fstype ? <span className="mono">{b.fstype}</span> : null}
                  {b.mount ? <span className="mono blk-mount">→ {b.mount}</span> : null}
                  {b.model ? <span className="dim blk-model">{b.model}</span> : null}
                </div>
              ))}
            </div>
          )}
        </FactsSection>
      )}

      {(ifaces.length > 0 || listening.length > 0 || d.publicIp || d.gateway || d.dns?.length) && (
        <FactsSection
          title="网络"
          sub={`${ifaces.length} 个网卡${listening.length ? ` · ${listening.length} 个监听端口` : ''}${d.gateway ? ` · 网关 ${d.gateway}` : ''}`}
        >
          <div className="kv-grid">
            <Kv label="公网出口 IP" value={d.publicIp || '—'} mono />
            <Kv label="默认网关" value={d.gateway ? `${d.gateway}${d.gatewayDev ? `（${d.gatewayDev}）` : ''}` : '—'} mono />
            <Kv label="DNS 服务器" value={d.dns?.length ? d.dns.join('  ') : '—'} mono span />
            <Kv label="网卡数量" value={ifaces.length ? `${ifaces.length} 个` : '—'} />
          </div>
          {ifaces.length > 0 && (
            <div className="iface-grid">
              {ifaces.map((i) => (
                <div className="iface" key={i.name}>
                  <div className="iface-head">
                    <b className="mono">{i.name}</b>
                    <span className={cls('badge', i.state === 'UP' || i.state === 'UNKNOWN' ? 'badge-ok' : 'badge-muted')}>{i.state || '未知'}</span>
                    {i.speedMbps ? <span className="badge badge-muted">{i.speedMbps} Mbps</span> : null}
                  </div>
                  <div className="iface-addrs">
                    {i.addresses.length ? (
                      i.addresses.map((a) => (
                        <span className="mono selectable" key={a}>
                          {a}
                        </span>
                      ))
                    ) : (
                      <span className="dim">无 IP 地址</span>
                    )}
                  </div>
                  <div className="iface-meta mono">{[i.mac ? `MAC ${i.mac}` : '', i.mtu ? `MTU ${i.mtu}` : ''].filter(Boolean).join(' · ') || '—'}</div>
                </div>
              ))}
            </div>
          )}
          {listening.length > 0 && (
            <div className="fact-block">
              <div className="fact-block-head">
                <span>监听端口</span>
                <b className="mono">{listening.length} 个</b>
              </div>
              <div className={cls('table-wrap', listening.length > 8 && 'is-scroll')}>
                <table className="fact-table">
                  <thead>
                    <tr>
                      <th>协议</th>
                      <th>监听地址</th>
                      <th className="num">端口</th>
                      <th>进程</th>
                    </tr>
                  </thead>
                  <tbody>
                    {listening.map((l) => (
                      <tr key={`${l.proto}-${l.address}-${l.port}-${l.pid ?? ''}`}>
                        <td>
                          <span className={cls('proto-pill', l.proto)}>{l.proto.toUpperCase()}</span>
                        </td>
                        <td className="mono">{l.address}</td>
                        <td className="num mono">{l.port}</td>
                        <td>
                          {l.process || <span className="dim">—</span>}
                          {l.pid ? <span className="dim mono"> · {l.pid}</span> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </FactsSection>
      )}

      {d.topMem?.length ? (
        <FactsSection title="内存占用最高的进程" sub={`进程快照 · ${fmtDateTime(d.collectedAt)} 采集 · 按常驻内存（RSS）排序`}>
          <ProcessTable rows={d.topMem} />
        </FactsSection>
      ) : null}

      <FactsSection title="系统与服务" sub="登录会话、安全策略、软件包与天耀服务状态">
        <div className="kv-grid kv-wrap">
          <Kv label="当前 SSH 用户" value={d.sshUser ? `${d.sshUser}${d.sshUid !== undefined ? `（uid ${d.sshUid}）` : ''}` : '—'} mono />
          <Kv label="用户组" value={d.sshGroups?.length ? d.sshGroups.join(' ') : '—'} mono title={d.sshGroups?.join(' ')} />
          <Kv label="登录 Shell" value={d.sshShell || '—'} mono />
          <Kv label="sudo 权限" value={d.sudo === true ? '可免密使用 sudo' : d.sudo === false ? '需要密码' : '—'} />
          <Kv label="家目录" value={d.sshHome || '—'} mono />
          <Kv
            label="交互登录会话"
            value={d.users?.length ? d.users.map((u) => `${u.name}@${u.tty || '?'}${u.from ? ` ← ${u.from}` : ''}`).join('；') : '无'}
            title={d.users?.map((u) => `${u.name} ${u.tty || ''} ${u.since || ''} ${u.from || ''}`).join('\n')}
          />
          <Kv label="防火墙" value={firewallLabel} />
          <Kv
            label="强制访问控制"
            value={`SELinux ${d.selinux ? d.selinux : '未启用'} · AppArmor ${d.apparmor === undefined ? '—' : d.apparmor ? '已启用' : '未启用'}`}
          />
          <Kv
            label="已安装软件包"
            value={d.packageCount !== undefined ? `${num(d.packageCount)} 个${d.packageManager ? `（${d.packageManager}）` : ''}` : '—'}
          />
          <Kv label="需要重启" value={d.rebootRequired ? '是，有待生效的系统更新' : '否'} />
          <Kv
            label="天耀节点服务"
            value={d.serviceActive === undefined ? '—' : d.serviceActive ? `运行中${d.coreVersion ? ` · sing-box ${d.coreVersion}` : ''}` : '未运行'}
          />
          <Kv label="主机指纹" value={info?.hostFingerprint || '首次连接后记录'} mono title={info?.hostFingerprint} />
        </div>
        {d.failedUnits?.length ? (
          <div className="unit-list">
            <div className="unit-head">
              <AlertTriangle size={13} /> 异常的服务单元（{d.failedUnits.length}）
            </div>
            {d.failedUnits.map((u) => (
              <div className="unit-row mono" key={u}>
                {u}
              </div>
            ))}
          </div>
        ) : (
          <div className="fact-note ok">
            <ShieldCheck size={13} /> 没有处于失败状态的 systemd 服务单元
          </div>
        )}
      </FactsSection>
    </>
  )
}
