import Foundation
import NovaEcouteCore
import Security

/// L'API du PC (`/cerveau`). Le jeton vient du trousseau macOS, jamais d'un fichier.
let baseCerveau = URL(string: "https://nova.tail9bf1b2.ts.net/cerveau")!
let serviceTrousseau = "fr.gadgeurx.nova.ecoute"
let compteTrousseau = "cerveau"

func lireJetonTrousseau() -> String? {
    let requete: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: serviceTrousseau,
        kSecAttrAccount as String: compteTrousseau,
        kSecReturnData as String: true,
        kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var resultat: CFTypeRef?
    let statut = SecItemCopyMatching(requete as CFDictionary, &resultat)
    guard statut == errSecSuccess, let data = resultat as? Data else {
        journal("trousseau : jeton illisible (\(statut))")
        return nil
    }
    return String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines)
}

struct Reglages {
    var wifiEcoute: [String] = []
    var consigneWhisper = ""
    var lieux: [String: String] = [:]
    var adressage = ReglagesAdressage()
}

struct ReponseEvenements {
    var acceptes = 0
    var doublons = 0
    var rejets: [(String, String)] = []
}

/// Le retour de la carte répond par une redirection 303 (pensée pour un navigateur) : on s'arrête
/// à elle au lieu de la suivre.
private final class SansRedirection: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest) async -> URLRequest? {
        nil
    }
}

final class Cerveau {
    private let jeton: String
    private let session: URLSession
    private let sessionSansRedirection: URLSession

    init(jeton: String) {
        self.jeton = jeton
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 20
        configuration.waitsForConnectivity = false
        session = URLSession(configuration: configuration)
        sessionSansRedirection = URLSession(configuration: configuration, delegate: SansRedirection(), delegateQueue: nil)
    }

    private func requete(_ chemin: String, corps: Data? = nil) -> URLRequest {
        var r = URLRequest(url: baseCerveau.appendingPathComponent(chemin))
        r.setValue("Bearer \(jeton)", forHTTPHeaderField: "Authorization")
        if let corps {
            r.httpMethod = "POST"
            r.httpBody = corps
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        return r
    }

    private func appeler(_ r: URLRequest) async throws -> [String: Any] {
        let (data, reponse) = try await session.data(for: r)
        let code = (reponse as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(code) else {
            throw NSError(domain: "Cerveau", code: code, userInfo: [NSLocalizedDescriptionKey: "PC : HTTP \(code)"])
        }
        return (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
    }

    func reglages() async throws -> Reglages {
        let objet = try await appeler(requete("v1/mac/reglages"))
        var r = Reglages()
        r.wifiEcoute = objet["wifi_ecoute"] as? [String] ?? []
        r.consigneWhisper = objet["consigne_whisper"] as? String ?? ""
        r.lieux = objet["lieux_wifi"] as? [String: String] ?? [:]
        r.adressage = ReglagesAdressage(json: objet["adressage"] as? [String: Any])
        return r
    }

    /// Envoie des événements déjà encodés en JSON (tels qu'ils sont rangés dans la file).
    func envoyer(_ jsons: [String]) async throws -> ReponseEvenements {
        let corps = "{\"evenements\":[" + jsons.joined(separator: ",") + "]}"
        let objet = try await appeler(requete("v1/evenements", corps: corps.data(using: .utf8)))
        var r = ReponseEvenements()
        r.acceptes = objet["acceptes"] as? Int ?? 0
        r.doublons = objet["doublons"] as? Int ?? 0
        for rejet in objet["rejets"] as? [[String: Any]] ?? [] {
            r.rejets.append((rejet["source_id"] as? String ?? "?", rejet["raison"] as? String ?? "?"))
        }
        return r
    }

    /// Actions prêtes à exécuter sur le Mac, dans l'ordre.
    func actionsMac() async throws -> [[String: Any]] {
        try await appeler(requete("v1/mac/actions"))["actions"] as? [[String: Any]] ?? []
    }

    /// `{"ok":true,"resultat":{...}}` ou `{"ok":false,"erreur":"..."}`.
    func acquitterAction(_ id: String, corps: Data) async throws {
        _ = try await appeler(requete("v1/mac/actions/\(id)", corps: corps))
    }

    /// Index des notes de tous les comptes (`{"notes":[...]}`).
    func envoyerIndexNotes(_ corps: Data) async throws {
        _ = try await appeler(requete("v1/mac/notes", corps: corps))
    }

    /// Empreinte vocale de Romain calculée par le PC à partir de ses dictées ; nil (404) tant
    /// qu'elle n'existe pas.
    func empreinteRomain() async throws -> [Float]? {
        do {
            let objet = try await appeler(requete("v1/mac/romain"))
            guard let base64 = objet["vecteur"] as? String, let data = Data(base64Encoded: base64), !data.isEmpty else { return nil }
            let vecteur = data.withUnsafeBytes { Array($0.bindMemory(to: Float32.self)) }
            if let dim = objet["dim"] as? Int, dim != vecteur.count {
                journal("empreinte de Romain : \(vecteur.count) valeurs au lieu de \(dim), ignorée")
                return nil
            }
            return vecteur
        } catch let erreur as NSError where erreur.domain == "Cerveau" && erreur.code == 404 {
            return nil
        }
    }

    /// Journal des décisions d'adressage (`{"decisions":[...]}`).
    func envoyerAdressage(_ decisions: [[String: Any]]) async throws {
        let corps = try JSONSerialization.data(withJSONObject: ["decisions": decisions])
        _ = try await appeler(requete("v1/adressage", corps: corps))
    }

    /// Retour de Romain sur une carte : « Répondre » (oui) ou « Ignorer » (non). Réponse 303 attendue.
    func retourAdressage(_ id: String, oui: Bool) async throws {
        let chemin = "adressage/\(id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id)/\(oui ? "oui" : "non")"
        let (_, reponse) = try await sessionSansRedirection.data(for: requete(chemin, corps: Data()))
        let code = (reponse as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<400).contains(code) else {
            throw NSError(domain: "Cerveau", code: code, userInfo: [NSLocalizedDescriptionKey: "PC : HTTP \(code)"])
        }
    }

    func etat() async throws -> [String: Any] {
        try await appeler(requete("v1/etat"))
    }
}
