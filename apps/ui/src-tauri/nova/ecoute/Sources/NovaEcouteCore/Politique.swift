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

    public init() {}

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

    public mutating func changerSsid(_ nouveau: String?) {
        guard nouveau != ssid else { return }
        ssid = nouveau
        mode = .auto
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
