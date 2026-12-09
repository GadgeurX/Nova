import Foundation

/// Quand l'écoute tourne. Automatique : seulement sur un wifi de la liste `wifi_ecoute` du PC,
/// hors pause et dans les plages horaires de l'écran « Écoute ambiante ». Une bascule à la main
/// (menu, raccourci, écran) ou la commande vocale prend le pas jusqu'au prochain changement de
/// réseau, qui ramène le mode automatique. Les interdits (écoute désactivée, wifi ou appli exclus)
/// tiennent même activée à la main.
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
    public private(set) var regles = ReglesEcoute()
    /// Nom de l'appli exclue dont l'audio est actif, tenu à jour par le moteur.
    public var appliExclueActive: String?
    /// L'heure de l'évaluation (pause, plages), avancée par le moteur.
    public var heure = Date()
    public var fuseau = TimeZone.current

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

    public var active: Bool { interdit == nil && blocageAuto == nil && actifSelonMode }

    private var actifSelonMode: Bool {
        switch mode {
        case .forceeActive: return true
        case .forceeCoupee: return false
        case .auto: return surReseauDEcoute
        }
    }

    /// Ce qui empêche l'écoute quoi qu'il arrive.
    private var interdit: String? {
        if !regles.autorisee { return "écoute désactivée dans les réglages" }
        if let ssid, regles.lieuxExclus.contains(ssid) { return "wifi « \(ssid) » exclu" }
        if let appli = appliExclueActive { return "\(appli) utilise l'audio" }
        return nil
    }

    /// Ce qui suspend le mode automatique seulement (un geste manuel passe outre).
    private var blocageAuto: String? {
        guard mode == .auto else { return nil }
        if let fin = regles.pauseJusqua, heure < fin {
            let f = DateFormatter()
            f.dateFormat = "HH:mm"
            f.timeZone = fuseau
            return "en pause jusqu'à \(f.string(from: fin))"
        }
        if !regles.plages.isEmpty, !regles.plages.contains(where: { $0.contient(heure, fuseau: fuseau) }) {
            return "hors des plages horaires"
        }
        return nil
    }

    public var surReseauDEcoute: Bool {
        guard let ssid else { return false }
        return reseaux.contains(ssid)
    }

    /// Pourquoi l'écoute est dans cet état, en clair pour le menu.
    public var raison: String {
        if let interdit { return interdit }
        if let blocageAuto { return blocageAuto }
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

    /// Réglages relus sur le PC. Une nouvelle pause ramène le mode automatique : elle vient d'être
    /// demandée, elle l'emporte sur le geste manuel d'avant.
    public mutating func changerRegles(_ nouvelles: ReglesEcoute) {
        if let pause = nouvelles.pauseJusqua, pause != regles.pauseJusqua { mode = .auto }
        regles = nouvelles
    }

    public mutating func basculer() {
        mode = active ? .forceeCoupee : .forceeActive
    }

    public mutating func activer(_ valeur: Bool) {
        mode = valeur ? .forceeActive : .forceeCoupee
    }
}

/// Réglages de l'écran « Écoute ambiante », lus dans `GET /v1/mac/reglages`. Absents : tout est permis.
public struct ReglesEcoute: Equatable {
    public var autorisee = true
    public var pauseJusqua: Date?
    public var plages: [PlageHoraire] = []
    public var lieuxExclus: [String] = []
    public var applisExclues: [String] = []

    public init() {}

    public init(json: [String: Any]?) {
        self.init()
        guard let json else { return }
        autorisee = json["ecoute_autorisee"] as? Bool ?? true
        pauseJusqua = (json["pause_jusqu_a"] as? String).flatMap { lireDateISO($0)?.date }
        plages = (json["plages"] as? [[String: Any]] ?? []).compactMap(PlageHoraire.init(json:))
        lieuxExclus = json["lieux_exclus"] as? [String] ?? []
        applisExclues = json["applis_exclues"] as? [String] ?? []
    }
}

/// Jours (1 = lundi … 7 = dimanche) et minutes depuis minuit, fin exclue. Une plage dont la fin
/// précède le début passe minuit : la suite appartient au jour où elle a commencé.
public struct PlageHoraire: Equatable {
    public var jours: Set<Int>
    public var debut: Int
    public var fin: Int

    public init(jours: Set<Int>, debut: Int, fin: Int) {
        self.jours = jours
        self.debut = debut
        self.fin = fin
    }

    init?(json: [String: Any]) {
        guard let debut = PlageHoraire.minutes(json["debut"]), let fin = PlageHoraire.minutes(json["fin"]) else { return nil }
        let jours = Set((json["jours"] as? [Int] ?? Array(1...7)).filter { (1...7).contains($0) })
        guard !jours.isEmpty else { return nil }
        self.init(jours: jours, debut: debut, fin: fin)
    }

    private static func minutes(_ valeur: Any?) -> Int? {
        guard let texte = valeur as? String else { return nil }
        let morceaux = texte.split(separator: ":").compactMap { Int($0) }
        guard morceaux.count == 2, (0...24).contains(morceaux[0]), (0..<60).contains(morceaux[1]) else { return nil }
        let total = morceaux[0] * 60 + morceaux[1]
        return total <= 24 * 60 ? total : nil
    }

    public func contient(_ date: Date, fuseau: TimeZone) -> Bool {
        var calendrier = Calendar(identifier: .gregorian)
        calendrier.timeZone = fuseau
        let c = calendrier.dateComponents([.weekday, .hour, .minute], from: date)
        let jour = ((c.weekday ?? 1) + 5) % 7 + 1
        let minute = (c.hour ?? 0) * 60 + (c.minute ?? 0)
        if debut <= fin { return jours.contains(jour) && minute >= debut && minute < fin }
        let veille = (jour + 5) % 7 + 1
        return (jours.contains(jour) && minute >= debut) || (jours.contains(veille) && minute < fin)
    }
}
