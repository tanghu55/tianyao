import Foundation

// Only an authenticated loopback SOCKS relay. No caller-provided configuration,
// file paths, node details, shell commands or administrative API on this core.
enum Request: Equatable {
    case off
    case proxy(Int)
    case tun(Int, String)

    init?(_ line: String) {
        if line == "off" { self = .off; return }
        let fields = line.split(separator: " ", omittingEmptySubsequences: false)
        guard fields.count >= 2, let port = Int(fields[1]), (1024...65535).contains(port) else { return nil }
        if fields.count == 2 && fields[0] == "proxy" { self = .proxy(port); return }
        guard fields.count == 3, fields[0] == "tun",
              fields[2].utf8.count == 32, fields[2].allSatisfy({ $0.isASCII && $0.isHexDigit }) else { return nil }
        self = .tun(port, String(fields[2]))
    }
}

func bridgeConfig(port: Int, key: String) throws -> Data {
    let config: Settings = [
        "log": ["level": "info", "timestamp": false] as Settings,
        "inbounds": [[
            "type": "tun", "tag": "tun-in", "stack": "mixed", "auto_route": true,
            "dns_mode": "hijack", "mtu": 9000, "address": ["172.28.241.1/30", "fdfe:dcba:9876::1/126"]
        ] as Settings],
        "outbounds": [[
            "type": "socks", "tag": "local", "server": "127.0.0.1", "server_port": port,
            "version": "5", "username": "tianyao", "password": key
        ] as Settings],
        "route": ["final": "local", "rules": [
            ["port": 53, "action": "route", "outbound": "local", "override_address": "223.5.5.5"] as Settings
        ]] as Settings
    ]
    return try JSONSerialization.data(withJSONObject: config)
}

final class Tunnel {
    private let process = Process()
    private let output = Pipe()
    var running: Bool { process.isRunning }

    func start(port: Int, key: String) throws {
        let config = try bridgeConfig(port: port, key: key)
        let input = Pipe()
        process.executableURL = URL(fileURLWithPath: "/Library/PrivilegedHelperTools/com.tanghu55.tianyao.network/bridge")
        process.arguments = ["run", "-c", "stdin"]
        process.environment = ["PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "HOME": "/var/empty"]
        process.currentDirectoryURL = URL(fileURLWithPath: "/var/empty")
        process.standardInput = input
        process.standardOutput = output
        process.standardError = output
        try process.run()
        try input.fileHandleForWriting.write(contentsOf: config)
        try input.fileHandleForWriting.close()
        let reader = output.fileHandleForReading
        var poller = pollfd(fd: reader.fileDescriptor, events: Int16(POLLIN), revents: 0)
        var log = ""
        let deadline = ProcessInfo.processInfo.systemUptime + 8
        while ProcessInfo.processInfo.systemUptime < deadline {
            if poll(&poller, 1, 100) <= 0 { continue }
            let chunk = reader.availableData
            if chunk.isEmpty { break }
            log = String((log + String(decoding: chunk, as: UTF8.self)).suffix(2048))
            if log.contains("sing-box started") && running {
                // Drain without retaining or logging connection metadata.
                reader.readabilityHandler = { handle in
                    if handle.availableData.isEmpty { handle.readabilityHandler = nil }
                }
                return
            }
        }
        stop()
        if log.contains("operation not permitted") { throw NetworkFailure("macOS 拒绝网络服务创建虚拟网卡，请检查系统后台项目和网络策略") }
        let tail = log.split(separator: "\n").last.map { String($0.suffix(200)) } ?? "等待虚拟网卡就绪超时"
        throw NetworkFailure("TUN 启动失败，" + tail.replacingOccurrences(of: key, with: "***"))
    }

    func stop() {
        guard running else { return }
        process.terminate()
        for _ in 0..<50 where running { usleep(50_000) }
        if running { kill(process.processIdentifier, SIGKILL) }
        process.waitUntilExit()
    }
    deinit { stop() }
}
