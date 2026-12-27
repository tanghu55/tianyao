import Foundation
import SystemConfiguration

struct NetworkFailure: Error {
    let message: String
    init(_ message: String) { self.message = message }
}

// Keep the original settings in a root-only file, never in the app's working directory.
typealias Settings = [String: Any]
let recovery = URL(fileURLWithPath: "/var/db/com.tanghu55.tianyao.network.plist")
let protocols = ["HTTP", "HTTPS", "SOCKS"]

func proxySettings(_ current: Settings, port: Int) -> Settings {
    var result = current
    for name in protocols {
        result[name + "Enable"] = 1
        result[name + "Proxy"] = "127.0.0.1"
        result[name + "Port"] = port
    }
    return result
}

// Restore only fields still controlled by Tianyao. Keep later manual changes.
func restoredSettings(_ current: Settings, original: Settings, port: Int) -> Settings {
    var result = current
    for name in protocols where current[name + "Proxy"] as? String == "127.0.0.1"
        && current[name + "Port"] as? Int == port && current[name + "Enable"] as? Int == 1 {
        for suffix in ["Proxy", "Enable", "Port"] {
            result[name + suffix] = original[name + suffix]
        }
    }
    return result
}

func setProxy(_ port: Int?) throws {
    let saved = FileManager.default.fileExists(atPath: recovery.path)
    if port == nil && !saved { return }
    let failure = NetworkFailure("无法提交系统代理设置，请检查网络管理策略")
    guard let prefs = SCPreferencesCreate(nil, "Tianyao" as CFString, nil),
          SCPreferencesLock(prefs, false) else { throw NetworkFailure("网络设置正忙，请稍后重试") }
    defer { SCPreferencesUnlock(prefs) }
    SCPreferencesSynchronize(prefs)
    var snapshots: [String: Settings] = [:]
    var lastPort = 0
    if saved {
        let data = try Data(contentsOf: recovery)
        guard let record = try PropertyListSerialization.propertyList(from: data, format: nil) as? Settings,
              let originals = record["services"] as? [String: Settings],
              let prior = record["port"] as? Int else { throw failure }
        snapshots = originals
        lastPort = prior
    }
    let services: [SCNetworkService]
    if port != nil {
        guard let current = SCNetworkSetCopyCurrent(prefs),
              let list = SCNetworkSetCopyServices(current) as? [SCNetworkService] else { throw failure }
        services = list.filter { SCNetworkServiceGetEnabled($0) }
    } else {
        services = snapshots.keys.compactMap { SCNetworkServiceCopy(prefs, $0 as CFString) }
    }
    var changes = 0
    for service in services {
        guard let id = SCNetworkServiceGetServiceID(service) as String?,
              let proto = SCNetworkServiceCopyProtocol(service, kSCNetworkProtocolTypeProxies),
              SCNetworkProtocolGetEnabled(proto) else { continue }
        let current = SCNetworkProtocolGetConfiguration(proto) as? Settings ?? [:]
        let target: Settings
        if let port = port {
            if snapshots[id] == nil { snapshots[id] = current }
            target = proxySettings(current, port: port)
        } else if let original = snapshots[id] {
            target = restoredSettings(current, original: original, port: lastPort)
        } else { continue }
        guard SCNetworkProtocolSetConfiguration(proto, target as CFDictionary) else { throw failure }
        changes += 1
    }
    if let port = port {
        guard changes > 0 else { throw NetworkFailure("没有可设置代理的网络服务") }
        let data = try PropertyListSerialization.data(fromPropertyList: ["services": snapshots, "port": port],
                                                       format: .binary, options: 0)
        try data.write(to: recovery, options: .atomic)
    }
    if changes > 0 {
        guard SCPreferencesCommitChanges(prefs), SCPreferencesApplyChanges(prefs) else { throw failure }
    }
    if port == nil { try FileManager.default.removeItem(at: recovery) }
}

// MARK: - DNS takeover while TUN is active

let dnsRecovery = URL(fileURLWithPath: "/var/db/com.tanghu55.tianyao.network.dns.plist")
// Public resolvers whose packets are routed into the TUN and hijacked by the bridge.
let takeoverDNS = ["8.8.8.8", "1.1.1.1"]

func dnsSettings(_ current: Settings, servers: [String]) -> Settings {
    var result = current
    result["ServerAddresses"] = servers
    return result
}

// Restore only the DNS servers still controlled by Tianyao. Keep later manual changes.
func restoredDNS(_ current: Settings, original: Settings, servers: [String]) -> Settings {
    guard current["ServerAddresses"] as? [String] == servers else { return current }
    var result = current
    if let addresses = original["ServerAddresses"] {
        result["ServerAddresses"] = addresses
    } else {
        result.removeValue(forKey: "ServerAddresses")
    }
    return result
}

// The DHCP resolver is usually the LAN router, whose traffic bypasses the TUN
// routes. Point every enabled network service at resolvers inside the tunnel
// and keep the original settings in a root-only file.
func setDNS(_ servers: [String]?) throws {
    let saved = FileManager.default.fileExists(atPath: dnsRecovery.path)
    if servers == nil && !saved { return }
    let failure = NetworkFailure("无法提交系统 DNS 设置，请检查网络管理策略")
    guard let prefs = SCPreferencesCreate(nil, "Tianyao" as CFString, nil),
          SCPreferencesLock(prefs, false) else { throw NetworkFailure("网络设置正忙，请稍后重试") }
    defer { SCPreferencesUnlock(prefs) }
    SCPreferencesSynchronize(prefs)
    var snapshots: [String: Settings] = [:]
    if saved {
        let data = try Data(contentsOf: dnsRecovery)
        guard let record = try PropertyListSerialization.propertyList(from: data, format: nil) as? Settings,
              let originals = record["services"] as? [String: Settings] else { throw failure }
        snapshots = originals
    }
    let services: [SCNetworkService]
    if servers != nil {
        guard let current = SCNetworkSetCopyCurrent(prefs),
              let list = SCNetworkSetCopyServices(current) as? [SCNetworkService] else { throw failure }
        services = list.filter { SCNetworkServiceGetEnabled($0) }
    } else {
        services = snapshots.keys.compactMap { SCNetworkServiceCopy(prefs, $0 as CFString) }
    }
    var matched = 0
    var changes = 0
    for service in services {
        guard let id = SCNetworkServiceGetServiceID(service) as String?,
              let proto = SCNetworkServiceCopyProtocol(service, kSCNetworkProtocolTypeDNS),
              SCNetworkProtocolGetEnabled(proto) else { continue }
        let current = SCNetworkProtocolGetConfiguration(proto) as? Settings ?? [:]
        let target: Settings
        if let servers = servers {
            if snapshots[id] == nil { snapshots[id] = current }
            target = dnsSettings(current, servers: servers)
        } else if let original = snapshots[id] {
            target = restoredDNS(current, original: original, servers: takeoverDNS)
        } else { continue }
        matched += 1
        if NSDictionary(dictionary: target).isEqual(to: current) { continue }
        guard SCNetworkProtocolSetConfiguration(proto, target.isEmpty ? nil : target as CFDictionary) else { throw failure }
        changes += 1
    }
    if servers != nil {
        guard matched > 0 else { throw NetworkFailure("没有可设置 DNS 的网络服务") }
        let data = try PropertyListSerialization.data(fromPropertyList: ["services": snapshots], format: .binary, options: 0)
        try data.write(to: dnsRecovery, options: .atomic)
    }
    if changes > 0 {
        guard SCPreferencesCommitChanges(prefs), SCPreferencesApplyChanges(prefs) else { throw failure }
    }
    if servers == nil { try? FileManager.default.removeItem(at: dnsRecovery) }
}
