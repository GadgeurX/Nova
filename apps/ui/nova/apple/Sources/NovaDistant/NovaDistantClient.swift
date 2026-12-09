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
    /// No answer (network cut, PC off, remote access closed). Keeps the URLSession error code and the
    /// host:port tried, shown on the watch so a failure can be diagnosed from the screen.
    /// `ip`: what this device's DNS gave for the host (a 100.x address is the tailnet, not Funnel).
    case reseau(code: Int, hote: String, ip: String?)
}

/// The only way the watch and the iPhone App Intents talk to Nova: the PC's remote routes
/// (`/distant/v1/...`, docs/apple-watch.md), with the device token.
struct NovaDistantClient {
    /// Read at each call so a pairing done meanwhile is used at once.
    let acces: () -> NovaAcces?
    var session: URLSession = .shared
    /// DNS lookup, only after a network failure: the address shown on the watch to tell the tailnet
    /// (100.x, via the iPhone's Tailscale) from the public Funnel address.
    var resoudre: @Sendable (String) async -> String? = NovaDistantClient.resoudreDNS

    static func resoudreDNS(_ hote: String) async -> String? {
        await Task.detached {
            var indices = addrinfo(ai_flags: 0, ai_family: AF_UNSPEC, ai_socktype: SOCK_STREAM, ai_protocol: 0,
                                   ai_addrlen: 0, ai_canonname: nil, ai_addr: nil, ai_next: nil)
            var resultat: UnsafeMutablePointer<addrinfo>?
            guard getaddrinfo(hote, nil, &indices, &resultat) == 0, let premier = resultat else { return nil }
            defer { freeaddrinfo(resultat) }
            var tampon = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            guard getnameinfo(premier.pointee.ai_addr, premier.pointee.ai_addrlen, &tampon, socklen_t(tampon.count),
                              nil, 0, NI_NUMERICHOST) == 0 else { return nil }
            return String(cString: tampon)
        }.value
    }

    /// The active sessions of the account, most recent first (`GET /distant/v1/sessions`).
    func sessions() async throws -> [NovaSessionResume] {
        // A loaded PC took 17 to 44 s on a cache miss (2026-12-09).
        let data = try await envoyerRequete(methode: "GET", chemin: Self.chemin("sessions"), corps: nil, delai: 60)
        do {
            return try JSONDecoder().decode(NovaListeSessions.self, from: data).sessions
        } catch {
            throw NovaDistantErreur.serveur(statut: 200, message: "réponse illisible")
        }
    }

    /// `session`: nil for the Nova conversation (the coordinator), else any active session id.
    /// `attendre`: seconds the PC may hold the answer while the agent replies (long poll, 0 to 25).
    func conversation(session: String? = nil, attendre: Int = 0, limite: Int = 8) async throws -> NovaConversation {
        var composants = Self.chemin(session.map { "sessions/\($0)" } ?? "conversation")
        composants.queryItems = [
            URLQueryItem(name: "limite", value: String(limite)),
            URLQueryItem(name: "attendre", value: String(max(0, min(attendre, 25)))),
        ]
        let data = try await envoyerRequete(methode: "GET", chemin: composants, corps: nil, delai: TimeInterval(attendre) + 60)
        do {
            return try JSONDecoder().decode(NovaConversation.self, from: data)
        } catch {
            throw NovaDistantErreur.serveur(statut: 200, message: "réponse illisible")
        }
    }

    /// `idClient` lets the PC drop a retried duplicate.
    func envoyer(texte: String, session: String? = nil, idClient: String = UUID().uuidString) async throws {
        let net = texte.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !net.isEmpty else { throw NovaDistantErreur.messageVide }
        _ = try await envoyerRequete(methode: "POST", chemin: Self.chemin(Self.routeMessage(session)), corps: ["texte": net, "idClient": idClient])
    }

    /// Dictation: the recorded voice (AAC in MP4) goes to the PC, Whisper transcribes it and the text
    /// is sent as a message. Returns the transcribed text. 422 (nothing heard) is an empty message.
    func envoyerVocal(audio: Data, session: String? = nil, idClient: String = UUID().uuidString) async throws -> String {
        let data: Data
        do {
            data = try await envoyerRequete(
                methode: "POST",
                chemin: Self.chemin(Self.routeMessage(session) + "-vocal"),
                brut: audio,
                type: "audio/mp4",
                entetes: ["X-Id-Client": idClient],
                delai: 90
            )
        } catch NovaDistantErreur.serveur(statut: 422, _) {
            throw NovaDistantErreur.messageVide
        }
        let texte = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["texte"] as? String
        return texte?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }

    private static func routeMessage(_ session: String?) -> String {
        session.map { "sessions/\($0)/message" } ?? "message"
    }

    /// A relative route, percent-encoded (session ids are opaque).
    private static func chemin(_ route: String) -> URLComponents {
        var composants = URLComponents()
        composants.path = route
        return composants
    }

    /// "Résumer et repartir" then, when given, the first message of the new session. Answers at once;
    /// the conversation shows `releve` until the new session is ready.
    func nouvelleSession(premierMessage: String?, idClient: String = UUID().uuidString) async throws {
        var corps = ["idClient": idClient]
        if let premier = premierMessage?.trimmingCharacters(in: .whitespacesAndNewlines), !premier.isEmpty {
            corps["premierMessage"] = premier
        }
        _ = try await envoyerRequete(methode: "POST", chemin: Self.chemin("nouvelle-session"), corps: corps)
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

    private func envoyerRequete(methode: String, chemin: URLComponents, corps: [String: String]?, delai: TimeInterval = 60) async throws -> Data {
        let json = try corps.map { try JSONSerialization.data(withJSONObject: $0, options: [.sortedKeys]) }
        return try await envoyerRequete(methode: methode, chemin: chemin, brut: json, type: "application/json", entetes: [:], delai: delai)
    }

    private func envoyerRequete(methode: String, chemin: URLComponents, brut: Data?, type: String, entetes: [String: String], delai: TimeInterval) async throws -> Data {
        guard let acces = acces() else { throw NovaDistantErreur.nonJumele }
        guard let url = chemin.url(relativeTo: acces.urlBase)?.absoluteURL else { throw NovaDistantErreur.nonJumele }
        var requete = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: delai)
        requete.httpMethod = methode
        requete.setValue("Bearer \(acces.jeton)", forHTTPHeaderField: "Authorization")
        requete.setValue("application/json", forHTTPHeaderField: "Accept")
        for (cle, valeur) in entetes { requete.setValue(valeur, forHTTPHeaderField: cle) }
        if let brut {
            requete.setValue(type, forHTTPHeaderField: "Content-Type")
            requete.httpBody = brut
        }

        let data: Data
        let reponse: URLResponse
        do {
            (data, reponse) = try await session.data(for: requete)
        } catch {
            let hote = [url.host, url.port.map(String.init)].compactMap { $0 }.joined(separator: ":")
            let ip = await url.host.asyncMap(resoudre)
            throw NovaDistantErreur.reseau(code: (error as NSError).code, hote: hote, ip: ip ?? nil)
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
    private static func cause(_ code: Int) -> String {
        switch URLError.Code(rawValue: code) {
        case .timedOut: return "délai dépassé"
        case .cannotFindHost, .dnsLookupFailed: return "adresse introuvable"
        case .cannotConnectToHost: return "connexion refusée"
        case .networkConnectionLost: return "connexion perdue"
        case .notConnectedToInternet: return "pas de réseau"
        case .dataNotAllowed, .internationalRoamingOff: return "données cellulaires refusées"
        case .secureConnectionFailed, .serverCertificateUntrusted, .serverCertificateHasBadDate,
             .serverCertificateNotYetValid, .serverCertificateHasUnknownRoot, .clientCertificateRejected:
            return "connexion sécurisée refusée"
        case .appTransportSecurityRequiresSecureConnection: return "bloqué par ATS"
        case .cancelled: return "requête annulée"
        default: return "erreur réseau"
        }
    }

    /// One short French sentence for the watch, Siri and the Shortcuts app.
    var phrase: String {
        switch self {
        case .nonJumele: return "Montre non jumelée. Sur l'iPhone : Raccourcis, « Jumeler l'Apple Watch avec Nova »."
        case .jetonRefuse: return "Accès refusé par le PC. Jumelez de nouveau depuis l'iPhone."
        case .tropDeDemandes: return "Trop de demandes. Réessayez dans un instant."
        case .messageVide: return "Rien entendu. Réessayez en parlant plus près de la montre."
        case .serveur(let statut, let message): return "Nova : \(message ?? "pas de réponse") (\(statut))."
        case .reseau(let code, let hote, let ip): return "Nova injoignable : \(Self.cause(code)) (\(code), \(hote) → \(ip ?? "DNS sans réponse"))."
        }
    }
}

private extension Optional {
    func asyncMap<U>(_ transformer: (Wrapped) async -> U) async -> U? {
        guard let valeur = self else { return nil }
        return await transformer(valeur)
    }
}
