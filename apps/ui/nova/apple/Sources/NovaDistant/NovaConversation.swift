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
