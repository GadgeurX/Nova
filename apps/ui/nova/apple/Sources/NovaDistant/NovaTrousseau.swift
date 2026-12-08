import Foundation
import Security

/// The device token lives only in this device's keychain: readable after the first unlock, never
/// synced to iCloud nor restored on another device.
enum NovaTrousseau {
    private static let service = "fr.nova.distant"
    private static let compte = "acces"

    static func lire() -> NovaAcces? {
        var requete = base
        requete[kSecReturnData as String] = true
        requete[kSecMatchLimit as String] = kSecMatchLimitOne
        var resultat: AnyObject?
        guard SecItemCopyMatching(requete as CFDictionary, &resultat) == errSecSuccess,
              let data = resultat as? Data,
              let objet = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else { return nil }
        return NovaAcces(contexteMontre: [NovaAcces.cleContexte: objet])
    }

    @discardableResult
    static func enregistrer(_ acces: NovaAcces) -> Bool {
        guard let objet = acces.contexteMontre[NovaAcces.cleContexte],
              let data = try? JSONSerialization.data(withJSONObject: objet)
        else { return false }
        effacer()
        var ajout = base
        ajout[kSecValueData as String] = data
        ajout[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(ajout as CFDictionary, nil) == errSecSuccess
    }

    static func effacer() {
        SecItemDelete(base as CFDictionary)
    }

    private static var base: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: compte,
            kSecAttrSynchronizable as String: false,
        ]
    }
}
