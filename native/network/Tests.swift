import Foundation

@main struct Tests {
    static func main() throws {
        let key = String(repeating: "a", count: 32)
        precondition(Request("tun 7890 " + key) == .tun(7890, key))
        precondition(Request("proxy 65535") == .proxy(65535))
        precondition(Request("off") == .off)
        for invalid in ["proxy 80", "proxy 65536", "off now", "tun 7890 /tmp/path", "exec", "tun 0 " + key] {
            precondition(Request(invalid) == nil)
        }
        let original: Settings = ["HTTPProxy": "example.org", "HTTPPort": 4321, "HTTPEnable": 1, "ExceptionsList": ["local"]]
        var current = proxySettings(original, port: 7890)
        precondition(NSDictionary(dictionary: restoredSettings(current, original: original, port: 7890)).isEqual(to: original))
        current["HTTPProxy"] = "edited"
        precondition(restoredSettings(current, original: original, port: 7890)["HTTPProxy"] as? String == "edited")
        let dnsOriginal: Settings = ["SupplementalMatchDomains": ["corp.local"]]
        let dnsApplied = dnsSettings(dnsOriginal, servers: takeoverDNS)
        precondition(dnsApplied["ServerAddresses"] as? [String] == takeoverDNS)
        precondition(dnsApplied["SupplementalMatchDomains"] as? [String] == ["corp.local"])
        precondition(NSDictionary(dictionary: restoredDNS(dnsApplied, original: dnsOriginal, servers: takeoverDNS)).isEqual(to: dnsOriginal))
        let dnsKept = restoredDNS(dnsApplied, original: [:], servers: takeoverDNS)
        precondition(dnsKept["ServerAddresses"] == nil)
        precondition(dnsKept["SupplementalMatchDomains"] as? [String] == ["corp.local"])
        precondition(restoredDNS(dnsApplied, original: dnsOriginal, servers: ["9.9.9.9"])["ServerAddresses"] as? [String] == takeoverDNS)
        let dnsManual = dnsSettings([:], servers: ["9.9.9.9"])
        precondition(restoredDNS(dnsManual, original: [:], servers: takeoverDNS)["ServerAddresses"] as? [String] == ["9.9.9.9"])
        FileHandle.standardOutput.write(try bridgeConfig(port: 27100, key: key))
    }
}
