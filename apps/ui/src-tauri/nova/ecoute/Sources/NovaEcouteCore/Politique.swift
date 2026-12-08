import Foundation

/// Quand l'écoute tourne. Automatique : seulement sur un wifi de la liste `wifi_ecoute` du PC.
/// Une bascule à la main (menu, raccourci) ou la commande vocale prend le pas jusqu'au prochain
/// changement de réseau, qui ramène le mode automatique.
public struct PolitiqueEcoute: Equatable {
    public enum Mode: String, Codable, Equatable {
        case auto
        case forceeActive = "forcee_active"
        case forceeCoupee = "forcee_coupee"
    }

    public private(set) var mode: Mode = .auto
    public private(set) var ssid: String?
    public private(set) var reseaux: [String] = []
    public private(set) var reseauxConnus = false
    /// Dernier réseau effectivement lu : un geste manuel tient jusqu'à ce qu'un autre le remplace.
    public private(set) var dernierReseau: String?

    public init() {}

    /// Ce qui survit à un relancement de l'app (installation comprise) : le geste manuel et le
    /// réseau sur lequel il a été fait.
    public struct Memoire: Codable, Equatable {
        public var mode: Mode
        public var reseau: String?
    }

    public var memoire: Memoire { Memoire(mode: mode, reseau: dernierReseau) }

    public init(memoire: Memoire) {
        mode = memoire.mode
        dernierReseau = memoire.reseau
    }

    public var active: Bool {
        switch mode {
        case .forceeActive: return true
        case .forceeCoupee: return false
        case .auto: return surReseauDEcoute
        }
    }

    public var surReseauDEcoute: Bool {
        guard let ssid else { return false }
        return reseaux.contains(ssid)
    }

    /// Pourquoi l'écoute est dans cet état, en clair pour le menu.
    public var raison: String {
        switch mode {
        case .forceeActive: return "activée à la main"
        case .forceeCoupee: return "coupée à la main"
        case .auto:
            if surReseauDEcoute { return "wifi « \(ssid ?? "") »" }
            if !reseauxConnus { return "réglages du PC pas encore lus" }
            if ssid == nil { return "wifi inconnu" }
            return "wifi non déclaré"
        }
    }

    /// Le wifi lu par l'app. Seul un réseau qui en remplace un autre ramène le mode auto : la première
    /// lecture après un lancement, ou une lecture vide (wifi coupé ou illisible un instant), laisse
    /// le geste manuel en place.
    public mutating func changerSsid(_ nouveau: String?) {
        ssid = nouveau
        guard let nouveau else { return }
        if let dernierReseau, dernierReseau != nouveau { mode = .auto }
        dernierReseau = nouveau
    }

    public mutating func changerReseaux(_ liste: [String]) {
        reseaux = liste
        reseauxConnus = true
    }

    public mutating func basculer() {
        mode = active ? .forceeCoupee : .forceeActive
    }

    public mutating func activer(_ valeur: Bool) {
        mode = valeur ? .forceeActive : .forceeCoupee
    }
}
