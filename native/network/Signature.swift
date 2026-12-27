import Foundation
import Security

// A self-signed certificate is not a system trust anchor. Compare the actual
// signing certificates of the running client and the installed service.
private func signer(_ code: SecCode) -> Data? {
    var executable: SecStaticCode?
    var info: CFDictionary?
    let flags = SecCSFlags(rawValue: kSecCSSigningInformation)
    guard SecCodeCopyStaticCode(code, [], &executable) == errSecSuccess, let executable = executable,
          SecCodeCopySigningInformation(executable, flags, &info) == errSecSuccess,
          let certificates = (info as NSDictionary?)?[kSecCodeInfoCertificates] as? [SecCertificate],
          let leaf = certificates.first else { return nil }
    return SecCertificateCopyData(leaf) as Data
}

func verifiedClient(_ pid: pid_t) -> Bool {
    var service: SecCode?
    var client: SecCode?
    var requirement: SecRequirement?
    let attributes = [kSecGuestAttributePid as String: pid] as CFDictionary
    guard SecCodeCopySelf([], &service) == errSecSuccess, let service = service,
          let expected = signer(service),
          SecCodeCopyGuestWithAttributes(nil, attributes, [], &client) == errSecSuccess, let client = client,
          SecRequirementCreateWithString("identifier \"com.tanghu55.tianyao\"" as CFString, [], &requirement) == errSecSuccess,
          SecCodeCheckValidity(client, [], requirement) == errSecSuccess else { return false }
    return signer(client) == expected
}
