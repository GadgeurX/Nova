import Foundation
import WidgetKit

/// Last known state of the conversation, written by the watch app for its complication
/// (App Group shared defaults). The complication never calls the network itself.
struct NovaInstantane: Codable, Equatable {
    let etat: NovaConversation.Etat
    let parole: String?
    let texte: String?
    let date: Date

    static let cle = "nova.instantane"

    func encode() -> Data {
        (try? JSONEncoder().encode(self)) ?? Data()
    }

    static func lire(depuis data: Data?) -> NovaInstantane? {
        data.flatMap { try? JSONDecoder().decode(NovaInstantane.self, from: $0) }
    }

    /// The shared defaults of the App Group, named in the target's Info.plist (`NovaAppGroup`).
    static var reglagesPartages: UserDefaults? {
        (Bundle.main.object(forInfoDictionaryKey: "NovaAppGroup") as? String).flatMap { UserDefaults(suiteName: $0) }
    }

    static func enregistrer(_ instantane: NovaInstantane) {
        reglagesPartages?.set(instantane.encode(), forKey: cle)
    }

    /// Saves the snapshot and reloads the widgets, only when what they show changed (the date alone
    /// is not a change). Returns whether it published.
    @discardableResult
    static func publier(_ instantane: NovaInstantane) -> Bool {
        guard !instantane.memeAffichage(que: dernier()) else { return false }
        enregistrer(instantane)
        WidgetCenter.shared.reloadAllTimelines()
        return true
    }

    func memeAffichage(que autre: NovaInstantane?) -> Bool {
        guard let autre else { return false }
        return etat == autre.etat && parole == autre.parole && texte == autre.texte
    }

    static func dernier() -> NovaInstantane? {
        lire(depuis: reglagesPartages?.data(forKey: cle))
    }
}

extension NovaConversation.Etat: Encodable {
    func encode(to encoder: Encoder) throws {
        var conteneur = encoder.singleValueContainer()
        try conteneur.encode(rawValue)
    }

    var libelle: String {
        switch self {
        case .attend: return "Nova attend"
        case .repond: return "Nova répond…"
        case .bloquee: return "Autorisation demandée"
        case .releve: return "Nouvelle session…"
        }
    }

    /// State of a session in the sessions list.
    var libelleSession: String {
        switch self {
        case .attend: return "A fini"
        case .repond: return "Travaille"
        case .bloquee: return "Attend une permission"
        case .releve: return "Nouvelle session…"
        }
    }
}
