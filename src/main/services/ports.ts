export interface ListeningPorts {
  tcp: Set<number>
  udp: Set<number>
  /** 已被天耀自身服务进程（tianyao-sing-box）监听的端口，重新部署时应视为可用 */
  ownTcp: Set<number>
  ownUdp: Set<number>
}

const SS_STATE = /^(LISTEN|UNCONN|ESTAB|SYN-|TIME-|CLOSE-|FIN-|LAST-ACK|CLOSING|CLOSED|UNKNOWN)/i

/**
 * 解析 `ss -lntup` 或 `netstat -lntup` 的输出。
 * ss 列序：Proto State Recv-Q Send-Q Local Peer [users:(("name",pid=…))]
 * netstat 列序：Proto Recv-Q Send-Q Local Peer [State] [pid/name]
 * 进程名为 tianyao*（tianyao-sing-box）的监听端口视为天耀自有。
 */
export function parseListeningPorts(stdout: string): ListeningPorts {
  const tcp = new Set<number>()
  const udp = new Set<number>()
  const ownTcp = new Set<number>()
  const ownUdp = new Set<number>()
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim()
    const parts = line.split(/\s+/)
    if (parts.length < 5) continue
    const proto = parts[0].toLowerCase()
    if (!proto.startsWith('tcp') && !proto.startsWith('udp')) continue
    const isTcp = proto.startsWith('tcp')
    const ssStyle = SS_STATE.test(parts[1] || '')
    let local: string
    let listening: boolean
    let isOwn: boolean
    if (ssStyle) {
      local = parts[4]
      listening = !isTcp || /^LISTEN/i.test(parts[1])
      isOwn = /users:\(\("tianyao/i.test(line)
    } else {
      // netstat：TCP 第 6 列为状态；UDP 无状态列
      if (isTcp && !/^LISTEN/i.test(parts[5] || '')) continue
      local = parts[3]
      listening = true
      isOwn = /(^|\s)\d+\/tianyao/i.test(line)
    }
    if (!local || !listening) continue
    const idx = local.lastIndexOf(':')
    if (idx < 0) continue
    const port = Number(local.slice(idx + 1))
    if (!Number.isInteger(port) || port <= 0 || port > 65535) continue
    if (isTcp) {
      tcp.add(port)
      if (isOwn) ownTcp.add(port)
    } else {
      udp.add(port)
      if (isOwn) ownUdp.add(port)
    }
  }
  return { tcp, udp, ownTcp, ownUdp }
}

export function emptyListeningPorts(): ListeningPorts {
  return { tcp: new Set(), udp: new Set(), ownTcp: new Set(), ownUdp: new Set() }
}
