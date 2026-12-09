import Foundation

/// The coordinator conversation as the PC exposes it to the watch (`GET /distant/v1/conversation`).
/// Contract: docs/apple-watch.md.
struct NovaConversation: Decodable, Equatable {
    enum Etat: String, Decodable, Equatable {
        /// Nova is idle: a message can be sent.
        case attend
        /// A turn is running.
        case repond
        /// Nova waits for a permission or a question answer (only the iPhone or the Mac can give it).
        case bloquee
        /// "Résumer et repartir" is running on the PC (45 to 60 s).
        case releve

        init(from decoder: Decoder) throws {
            let brut = try decoder.singleValueContainer().decode(String.self)
            // A state this build does not know yet is shown as idle rather than failing the screen.
            self = Etat(rawValue: brut) ?? .attend
        }
    }

    struct Message: Decodable, Equatable, Identifiable {
        enum Role: String, Decodable, Equatable {
            case utilisateur, nova
        }
        let id: String
        let role: Role
        let texte: String
        /// Milliseconds since 1970.
        let a: Double

        var lu: NovaReponseLue { NovaReponseLue(texte: texte) }
        var date: Date { Date(timeIntervalSince1970: a / 1000) }
    }

    let session: String
    let titre: String?
    let etat: Etat
    let messages: [Message]

    var derniereReponse: NovaReponseLue? {
        messages.last(where: { $0.role == .nova })?.lu
    }

    /// Nova's answer to the last user message: its last message after it. Nil while Nova has not
    /// written anything since.
    var reponseAuDernierMessage: NovaReponseLue? {
        let depuis = messages.lastIndex(where: { $0.role == .utilisateur }).map { messages.index(after: $0) } ?? messages.startIndex
        return messages[depuis...].last(where: { $0.role == .nova })?.lu
    }

    /// What the complication shows.
    var instantane: NovaInstantane {
        let reponse = derniereReponse
        return NovaInstantane(etat: etat, parole: reponse?.parole, texte: reponse?.court(maximum: 120), date: Date())
    }
}

/// One active session of the account, as listed for the watch (`GET /distant/v1/sessions`).
struct NovaSessionResume: Decodable, Equatable, Identifiable {
    let id: String
    let titre: String?
    /// Host name of the machine that runs it.
    let machine: String?
    /// attend = a fini, repond = travaille, bloquee = attend une permission.
    let etat: NovaConversation.Etat
    let majA: Double?

    var titreAffiche: String {
        let net = titre?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return net.isEmpty ? "Session sans titre" : net
    }
}

struct NovaListeSessions: Decodable {
    let sessions: [NovaSessionResume]
}
