import Foundation

// Exécuteur d'actions du Mac : ce qui ne dépend ni d'EventKit ni de Notes (journal des actions
// faites, HTML des notes, dates ISO), pour être testé sans toucher au compte réel.

/// Journal local des actions du PC, pour ne jamais exécuter deux fois la même. Une action est
/// inscrite « commencée » AVANT d'être exécutée : si le processus meurt au milieu, la relance
/// répond par un échec explicite au lieu de refaire l'action.
public final class JournalActions {
    public enum Decision: Equatable {
        case executer
        /// Déjà traitée : renvoyer cette réponse au PC (acquittement perdu ou action interrompue).
        case renvoyer(String)
    }

    private struct Entree: Codable {
        var etat: String // "commencee", "faite", "acquittee"
        var reponse: String?
        var date: Date
    }

    /// Le PC ne renvoie jamais une action acquittée ; on garde un mois de marge puis on oublie
    /// (une action restée « commencée » un mois ne reviendra pas non plus).
    private static let retention: TimeInterval = 30 * 86_400
    private static let reponseInterrompue: String = {
        let objet: [String: Any] = ["ok": false, "erreur": "exécution interrompue (Nova arrêtée au milieu) : état incertain, action non refaite"]
        let data = try! JSONSerialization.data(withJSONObject: objet, options: [.sortedKeys])
        return String(data: data, encoding: .utf8)!
    }()

    private let chemin: URL
    private var entrees: [String: Entree]
    private let verrou = NSLock()

    public init(chemin: URL) {
        self.chemin = chemin
        if let data = try? Data(contentsOf: chemin), let lu = try? JSONDecoder().decode([String: Entree].self, from: data) {
            entrees = lu
        } else {
            entrees = [:]
        }
    }

    public func decision(pour id: String) -> Decision {
        verrou.lock(); defer { verrou.unlock() }
        guard let entree = entrees[id] else { return .executer }
        if entree.etat == "commencee" { return .renvoyer(Self.reponseInterrompue) }
        return .renvoyer(entree.reponse ?? Self.reponseInterrompue)
    }

    public func commencer(_ id: String) throws {
        try modifier(id) { _ in Entree(etat: "commencee", reponse: nil, date: Date()) }
    }

    public func terminer(_ id: String, reponse: String) throws {
        try modifier(id) { _ in Entree(etat: "faite", reponse: reponse, date: Date()) }
    }

    public func acquitter(_ id: String, le date: Date = Date()) throws {
        try modifier(id) { ancienne in Entree(etat: "acquittee", reponse: ancienne?.reponse, date: date) }
    }

    private func modifier(_ id: String, _ transformer: (Entree?) -> Entree) throws {
        verrou.lock(); defer { verrou.unlock() }
        entrees[id] = transformer(entrees[id])
        let limite = Date().addingTimeInterval(-Self.retention)
        entrees = entrees.filter { $0.value.date > limite }
        try FileManager.default.createDirectory(at: chemin.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(entrees).write(to: chemin, options: .atomic)
    }
}

// MARK: - Notes (HTML du corps)

private func echapperHTML(_ texte: String) -> String {
    texte.replacingOccurrences(of: "&", with: "&amp;")
        .replacingOccurrences(of: "<", with: "&lt;")
        .replacingOccurrences(of: ">", with: "&gt;")
}

private func blocs(_ texte: String) -> [String] {
    texte.components(separatedBy: "\n").map { ligne in
        ligne.isEmpty ? "<div><br></div>" : "<div>\(echapperHTML(ligne))</div>"
    }
}

/// Corps d'une note neuve : le titre en gras en première ligne, puis le contenu ligne à ligne.
public func htmlNouvelleNote(titre: String, contenu: String) -> String {
    var html = "<div><b>\(echapperHTML(titre))</b></div>"
    if !contenu.isEmpty { html += blocs(contenu).joined() }
    return html
}

/// Le corps actuel, intact, suivi de l'ajout.
public func corpsComplete(_ corps: String, ajout: String) -> String {
    corps + blocs(ajout).joined()
}

/// Retire la dernière occurrence de l'ajout (tel que `corpsComplete` l'a écrit, éventuellement
/// séparé par des retours à la ligne que Notes insère entre les blocs). Nil si l'ajout n'y est plus.
public func corpsSansAjout(_ corps: String, ajout: String) -> String? {
    // Notes relit `&amp;` en `&amp` (sans point-virgule) : le point-virgule des entités est facultatif.
    let motif = blocs(ajout)
        .map { NSRegularExpression.escapedPattern(for: $0).replacingOccurrences(of: #"&(amp|lt|gt);"#, with: "&$1;?", options: .regularExpression) }
        .joined(separator: "\\s*") + "\\s*"
    guard let expression = try? NSRegularExpression(pattern: motif) else { return nil }
    let ns = corps as NSString
    guard let derniere = expression.matches(in: corps, range: NSRange(location: 0, length: ns.length)).last else { return nil }
    return ns.replacingCharacters(in: derniere.range, with: "")
}

// MARK: - Dates ISO

public struct DateISO {
    public let date: Date
    /// Vrai si une heure est donnée ; sinon une journée (rappel sans heure, événement d'une journée).
    public let avecHeure: Bool
    /// Composantes dans le fuseau local (jour seul si `avecHeure` est faux).
    public let composantes: DateComponents
}

/// `2026-12-08`, `2026-12-08T14:30`, `2026-12-08T14:30:00`, avec ou sans `Z` / `+01:00`.
/// Sans décalage, l'heure est celle du fuseau local.
public func lireDateISO(_ texte: String, fuseau: TimeZone = .current) -> DateISO? {
    let t = texte.trimmingCharacters(in: .whitespaces)
    var calendrier = Calendar(identifier: .gregorian)
    calendrier.timeZone = fuseau
    let format = DateFormatter()
    format.locale = Locale(identifier: "en_US_POSIX")
    format.calendar = calendrier
    format.timeZone = fuseau

    format.dateFormat = "yyyy-MM-dd"
    if t.count == 10, let jour = format.date(from: t) {
        return DateISO(date: jour, avecHeure: false, composantes: calendrier.dateComponents([.year, .month, .day], from: jour))
    }
    for f in ["yyyy-MM-dd'T'HH:mm:ss.SSSXXXXX", "yyyy-MM-dd'T'HH:mm:ssXXXXX", "yyyy-MM-dd'T'HH:mmXXXXX",
              "yyyy-MM-dd'T'HH:mm:ss.SSS", "yyyy-MM-dd'T'HH:mm:ss", "yyyy-MM-dd'T'HH:mm", "yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd HH:mm"] {
        format.dateFormat = f
        if let date = format.date(from: t) {
            let composantes = calendrier.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
            return DateISO(date: date, avecHeure: true, composantes: composantes)
        }
    }
    return nil
}

// MARK: - Choix du calendrier

public struct CalendrierCandidat {
    public let titre: String
    public let source: String
    public let modifiable: Bool
    public let identifiant: String
    public init(titre: String, source: String, modifiable: Bool, identifiant: String = "") {
        self.titre = titre
        self.source = source
        self.modifiable = modifiable
        self.identifiant = identifiant
    }

    /// `Titre (Source)` : la forme que le PC renvoie pour lever une ambiguïté.
    public var libelle: String { "\(titre) (\(source))" }
}

/// Repli quand le PC ne nomme rien (choix de Romain) : « R & A » sur iCloud, jamais Google.
public let repliEvenements = ["R & A 🐻👸🏼", "R & A", "Calendrier", "Calendar"]
public let repliRappels = ["Rappels", "Reminders"]

/// Sans nom : un calendrier (ou une liste) de la source iCloud, celui qui porte l'un des `noms`,
/// sinon le premier modifiable. Nil sans iCloud.
public func choisirParDefautICloud(_ candidats: [CalendrierCandidat], noms: [String]) -> Int? {
    let icloud = candidats.indices.filter {
        candidats[$0].modifiable && candidats[$0].source.compare("iCloud", options: .caseInsensitive) == .orderedSame
    }
    for nom in noms {
        if let i = icloud.first(where: { memeNom(candidats[$0].titre, nom) }) { return i }
    }
    return icloud.first
}

public enum ResolutionCalendrier: Equatable {
    case trouve(Int)
    /// Plusieurs calendriers modifiables portent ce nom : le PC doit demander lequel à Romain.
    case ambigu([Int])
    case introuvable
    /// Aucun nom donné et aucun calendrier iCloud modifiable.
    case sansRepli
}

private func memeNom(_ a: String, _ b: String) -> Bool {
    a.compare(b, options: [.caseInsensitive, .diacriticInsensitive]) == .orderedSame
}

/// N'importe quel calendrier modifiable de Romain, désigné par son identifiant, par `Titre (Source)`
/// ou par son titre seul ; sans rien, le repli iCloud.
public func resoudreCalendrier(_ candidats: [CalendrierCandidat], demande: String?, repli: [String]) -> ResolutionCalendrier {
    guard let demande = demande?.trimmingCharacters(in: .whitespaces), !demande.isEmpty else {
        return choisirParDefautICloud(candidats, noms: repli).map(ResolutionCalendrier.trouve) ?? .sansRepli
    }
    let modifiables = candidats.indices.filter { candidats[$0].modifiable }
    if let i = modifiables.first(where: { candidats[$0].identifiant == demande }) { return .trouve(i) }
    if let i = modifiables.first(where: { memeNom(candidats[$0].libelle, demande) }) { return .trouve(i) }
    let memes = modifiables.filter { memeNom(candidats[$0].titre, demande) }
    switch memes.count {
    case 0: return .introuvable
    case 1: return .trouve(memes[0])
    default: return .ambigu(memes)
    }
}
