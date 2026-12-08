import Foundation

/// What a device needs to reach Nova directly: the PC's remote base (HTTPS only) and its own token.
/// Created on the PC by the pairing route, stored in the device keychain (NovaTrousseau).
struct NovaAcces: Equatable {
    let urlBase: URL
    let jeton: String
    /// Device id on the PC, the handle used to revoke it.
    let appareil: String

    init(urlBase: URL, jeton: String, appareil: String) {
        self.urlBase = Self.avecBarreFinale(urlBase)
        self.jeton = jeton
        self.appareil = appareil
    }

    enum ErreurJumelage: Error { case reponseIllisible, pasHTTPS }

    /// Reads the PC answer to `POST /aiguillage/v1/distant/appareils`.
    static func depuisReponseJumelage(_ data: Data) throws -> NovaAcces {
        guard let objet = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw ErreurJumelage.reponseIllisible
        }
        return try depuis(objet)
    }

    // MARK: WatchConnectivity (one-time handoff of the watch token from the iPhone)

    static let cleContexte = "novaAccesMontre"

    var contexteMontre: [String: Any] {
        [Self.cleContexte: ["urlBase": urlBase.absoluteString, "jeton": jeton, "id": appareil]]
    }

    init?(contexteMontre: [String: Any]) {
        guard let objet = contexteMontre[Self.cleContexte] as? [String: Any], let acces = try? Self.depuis(objet) else {
            return nil
        }
        self = acces
    }

    private static func depuis(_ objet: [String: Any]) throws -> NovaAcces {
        guard let texte = objet["urlBase"] as? String, let url = URL(string: texte),
              let jeton = objet["jeton"] as? String, !jeton.isEmpty,
              let id = objet["id"] as? String, !id.isEmpty
        else { throw ErreurJumelage.reponseIllisible }
        guard url.scheme?.lowercased() == "https", url.host?.isEmpty == false else { throw ErreurJumelage.pasHTTPS }
        return NovaAcces(urlBase: url, jeton: jeton, appareil: id)
    }

    private static func avecBarreFinale(_ url: URL) -> URL {
        url.absoluteString.hasSuffix("/") ? url : URL(string: url.absoluteString + "/") ?? url
    }
}
