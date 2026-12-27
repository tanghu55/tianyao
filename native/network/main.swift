import Foundation
import SystemConfiguration

let base = "/Library/PrivilegedHelperTools/com.tanghu55.tianyao.network"
let appPath = "/Applications/Tianyao.app/Contents/MacOS/Tianyao"

func authorized(_ fd: Int32, _ owner: uid_t, verifySignature: Bool = false) -> Bool {
    var user: uid_t = 0, group: gid_t = 0, console: uid_t = 0
    var pid: pid_t = 0
    var size = socklen_t(MemoryLayout.size(ofValue: pid))
    var buffer = [CChar](repeating: 0, count: 4096)
    guard getpeereid(fd, &user, &group) == 0, user == owner,
          SCDynamicStoreCopyConsoleUser(nil, &console, nil) != nil, user == console,
          getsockopt(fd, SOL_LOCAL, LOCAL_PEERPID, &pid, &size) == 0, pid > 0,
          proc_pidpath(pid, &buffer, UInt32(buffer.count)) > 0 else { return false }
    return String(cString: buffer) == appPath && (!verifySignature || verifiedClient(pid))
}

func reply(_ fd: Int32, _ message: String) -> Bool {
    let line = message.replacingOccurrences(of: "\n", with: " ") + "\n"
    return line.withCString { send(fd, $0, line.utf8.count, 0) == line.utf8.count }
}

func serve(_ fd: Int32, _ owner: uid_t) {
    var bridge: Tunnel?
    var mode: Request = .off
    defer {
        bridge?.stop()
        try? setProxy(nil)
        try? setDNS(nil)
    }
    var buffer = [UInt8]()
    var poller = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
    var lastCheck = ProcessInfo.processInfo.systemUptime
    while true {
        if let bridge = bridge, !bridge.running { return }
        let now = ProcessInfo.processInfo.systemUptime
        if now - lastCheck > 2 {
            guard authorized(fd, owner) else { return }
            lastCheck = now
        }
        let ready = poll(&poller, 1, 400)
        if ready < 0 { if errno == EINTR { continue }; return }
        if ready == 0 { continue }
        var byte: UInt8 = 0
        guard read(fd, &byte, 1) == 1, buffer.count < 64 else { return }
        if byte != 10 { buffer.append(byte); continue }
        guard let request = Request(String(decoding: buffer, as: UTF8.self)), authorized(fd, owner) else { return }
        buffer.removeAll(keepingCapacity: true)
        do {
            if request != mode || request == .off {
                bridge?.stop()
                bridge = nil
                mode = .off
                try setProxy(nil)
                try setDNS(nil)
                switch request {
                case .off: break
                case let .proxy(port): try setProxy(port)
                case let .tun(port, key):
                    let tunnel = Tunnel()
                    try tunnel.start(port: port, key: key)
                    bridge = tunnel
                    do { try setDNS(takeoverDNS) } catch {
                        tunnel.stop()
                        bridge = nil
                        throw error
                    }
                }
                mode = request
            }
            if !reply(fd, "ok") { return }
        } catch {
            do { try setProxy(nil) } catch {
                _ = reply(fd, "restore 系统代理恢复失败，请在概览重试")
                return
            }
            try? setDNS(nil)
            if !reply(fd, "error " + ((error as? NetworkFailure)?.message ?? "网络服务操作失败")) { return }
        }
    }
}

func main() {
    guard getuid() == 0, CommandLine.arguments.count == 1 else { return }
    umask(0o077)
    signal(SIGPIPE, SIG_IGN)
    guard let raw = try? String(contentsOfFile: base + "/owner", encoding: .utf8),
          let owner = uid_t(raw.trimmingCharacters(in: .whitespacesAndNewlines)), owner >= 501 else { return }
    let listener = controlSocket()
    guard listener >= 0 else { return }
    _ = fcntl(listener, F_SETFD, FD_CLOEXEC)
    try? setProxy(nil)
    try? setDNS(nil)
    var poller = pollfd(fd: listener, events: Int16(POLLIN), revents: 0)
    while poll(&poller, 1, 30_000) > 0 {
        let client = accept(listener, nil, nil)
        if client < 0 { continue }
        _ = fcntl(client, F_SETFD, FD_CLOEXEC)
        if authorized(client, owner, verifySignature: true) { serve(client, owner) }
        close(client)
    }
}
main()
