import Foundation

enum NovaDistantErreur: Error, Equatable {
    /// No token on this device: pair it from the iPhone first.
    case nonJumele
    /// 401: token unknown, expired or revoked. Pair again.
    case jetonRefuse
    /// 429: the PC rate limit.
    case tropDeDemandes(reessayerDans: Int?)
    case messageVide
    case serveur(statut: Int, message: String?)
    /// No answer (network cut, PC off, remote access closed).
    case reseau
}

/// The only way the watch and the iPhone App Intents talk to Nova: the PC's remote routes
/// (`/distant/v1/...`, docs/apple-watch.md), with the device token.
struct NovaDistantClient {
    /// Read at each call so a pairing done meanwhile is used at once.
    let acces: () -> NovaAcces?
    var session: URLSession = .shared

    /// `attendre`: seconds the PC may hold the answer while Nova replies (long poll, 0 to 25).
    func conversation(attendre: Int = 0, limite: Int = 8) async throws -> NovaConversation {
        var composants = URLComponents()
        composants.path = "conversation"
        composants.queryItems = [
            URLQueryItem(name: "limite", value: String(limite)),
            URLQueryItem(name: "attendre", value: String(max(0, min(attendre, 25)))),
        ]
        let data = try await envoyerRequete(methode: "GET", chemin: composants, corps: nil, delai: TimeInterval(attendre) + 15)
        do {
            return try JSONDecoder().decode(NovaConversation.self, from: data)
        } catch {
            throw NovaDistantErreur.serveur(statut: 200, message: "réponse illisible")
        }
    }

    /// `idClient` lets the PC drop a retried duplicate.
    func envoyer(texte: String, idClient: String = UUID().uuidString) async throws {
        let net = texte.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !net.isEmpty else { throw NovaDistantErreur.messageVide }
        _ = try await envoyerRequete(methode: "POST", chemin: URLComponents(string: "message")!, corps: ["texte": net, "idClient": idClient])
    }

    /// "Résumer et repartir" then, when given, the first message of the new session. Answers at once;
    /// the conversation shows `releve` until the new session is ready.
    func nouvelleSession(premierMessage: String?, idClient: String = UUID().uuidString) async throws {
        var corps = ["idClient": idClient]
        if let premier = premierMessage?.trimmingCharacters(in: .whitespacesAndNewlines), !premier.isEmpty {
            corps["premierMessage"] = premier
        }
        _ = try await envoyerRequete(methode: "POST", chemin: URLComponents(string: "nouvelle-session")!, corps: corps)
    }

    /// Waits (long polls) until Nova is no longer busy or `delai` seconds have passed, and returns the
    /// last state read. Used by Siri: it shows the reply when it comes within the delay.
    func attendreFinDuTour(delai: Int) async throws -> NovaConversation {
        let limite = Date().addingTimeInterval(TimeInterval(delai))
        var conversation = try await conversation(attendre: min(delai, 25))
        while conversation.etat == .repond || conversation.etat == .releve {
            let reste = Int(limite.timeIntervalSinceNow)
            if reste < 2 || Task.isCancelled { break }
            conversation = try await self.conversation(attendre: min(reste, 25))
        }
        return conversation
    }

    private func envoyerRequete(methode: String, chemin: URLComponents, corps: [String: String]?, delai: TimeInterval = 20) async throws -> Data {
        guard let acces = acces() else { throw NovaDistantErreur.nonJumele }
        guard let url = chemin.url(relativeTo: acces.urlBase)?.absoluteURL else { throw NovaDistantErreur.nonJumele }
        var requete = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: delai)
        requete.httpMethod = methode
        requete.setValue("Bearer \(acces.jeton)", forHTTPHeaderField: "Authorization")
        requete.setValue("application/json", forHTTPHeaderField: "Accept")
        if let corps {
            requete.setValue("application/json", forHTTPHeaderField: "Content-Type")
            requete.httpBody = try JSONSerialization.data(withJSONObject: corps, options: [.sortedKeys])
        }

        let data: Data
        let reponse: URLResponse
        do {
            (data, reponse) = try await session.data(for: requete)
        } catch {
            throw NovaDistantErreur.reseau
        }
        let statut = (reponse as? HTTPURLResponse)?.statusCode ?? 0
        switch statut {
        case 200..<300:
            return data
        case 401, 403:
            throw NovaDistantErreur.jetonRefuse
        case 429:
            let apres = (reponse as? HTTPURLResponse)?.value(forHTTPHeaderField: "Retry-After").flatMap { Int($0) }
            throw NovaDistantErreur.tropDeDemandes(reessayerDans: apres)
        default:
            let message = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
            throw NovaDistantErreur.serveur(statut: statut, message: message)
        }
    }
}

extension NovaDistantErreur {
    /// One short French sentence for the watch, Siri and the Shortcuts app.
    var phrase: String {
        switch self {
        case .nonJumele: return "Montre non jumelée. Sur l'iPhone : Raccourcis, « Jumeler l'Apple Watch avec Nova »."
        case .jetonRefuse: return "Accès refusé par le PC. Jumelez de nouveau depuis l'iPhone."
        case .tropDeDemandes: return "Trop de demandes. Réessayez dans un instant."
        case .messageVide: return "Message vide."
        case .serveur(_, let message): return message.map { "Nova : \($0)" } ?? "Nova n'a pas pu répondre."
        case .reseau: return "Nova est injoignable. Le PC est-il allumé ?"
        }
    }
}
