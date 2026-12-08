import Foundation

/// Nova (Mac) : une phrase captée par l'écoute ambiante s'adresse-t-elle à Nova ? Calcul local,
/// sans réseau : le moteur rassemble les indices, ce fichier décide. En cas de doute, Nova ne parle
/// pas, il affiche une carte.

public enum DecisionAdressage: String, Codable, Equatable {
    case parler, carte, rien
}

public enum Declencheur: String, Codable, Equatable {
    case explicite, implicite
    /// Question en doute, confirmée par la phrase suivante de Romain.
    case confirmation
}

/// Seuils réglables, lus dans `GET /v1/mac/reglages` (champ `adressage`). Une clé absente ou d'un
/// mauvais type garde sa valeur par défaut.
public struct ReglagesAdressage: Equatable {
    public var seuilParler = 0.7
    public var seuilCarte = 0.4
    public var seuilSceneSensible = 0.9
    public var silenceAttenteMs = 1200.0
    public var interlocuteurActifS = 30.0
    public var echangeNovaS = 45.0
    public var voixRomainMin = 0.5
    public var declencheurExplicite = true
    /// Doute : petit son puis écoute de la phrase suivante pendant ces secondes.
    public var ecouteDouteS = 5.0
    public var sonDoute = true

    public init() {}

    public init(json: [String: Any]?) {
        self.init()
        guard let json else { return }
        func nombre(_ cle: String) -> Double? { (json[cle] as? NSNumber).map(\.doubleValue) }
        seuilParler = nombre("seuil_parler") ?? seuilParler
        seuilCarte = nombre("seuil_carte") ?? seuilCarte
        seuilSceneSensible = nombre("seuil_scene_sensible") ?? seuilSceneSensible
        silenceAttenteMs = nombre("silence_attente_ms") ?? silenceAttenteMs
        interlocuteurActifS = nombre("interlocuteur_actif_s") ?? interlocuteurActifS
        echangeNovaS = nombre("echange_nova_s") ?? echangeNovaS
        voixRomainMin = nombre("voix_romain_min") ?? voixRomainMin
        declencheurExplicite = json["declencheur_explicite"] as? Bool ?? declencheurExplicite
        ecouteDouteS = nombre("ecoute_doute_s") ?? ecouteDouteS
        sonDoute = json["son_doute"] as? Bool ?? sonDoute
    }
}

public struct IndicesAdressage: Equatable {
    /// Cosinus entre l'empreinte du tour et celle de Romain ; nil si l'une des deux manque.
    public var voixRomain: Double?
    /// Une autre voix de la pièce a parlé dans les `interlocuteur_actif_s` secondes précédentes.
    public var autreVoix = false
    /// Question ou demande (0 à 1).
    public var forme = 0.0
    /// Silence qui attend une réponse après la phrase (0 ou 1).
    public var pause = 0.0
    /// Nova a parlé ou répondu dans les `echange_nova_s` dernières secondes.
    public var echangeNova = false
    /// Avis du modèle local sur le contenu (0 à 1) ; nil s'il n'a pas été appelé ou n'a pas répondu.
    public var modeleLocal: Double?
    public var scene = "vie_courante"
    /// La phrase vient du son système (appel), pas du micro.
    public var sourceSysteme = false
    /// « Nova » en vocatif, au début ou à la fin de la phrase.
    public var explicite = false
    /// La phrase est la voix de Nova elle-même : jamais classée.
    public var voixNova = false

    public init() {}
}

public struct ResultatAdressage: Equatable {
    public var decision: DecisionAdressage
    public var score: Double
    public var declencheur: Declencheur
}

/// Similarité cosinus de deux empreintes vocales ; nil si elles ne sont pas comparables.
public func cosinus(_ a: [Float], _ b: [Float]) -> Double? {
    guard a.count == b.count, !a.isEmpty else { return nil }
    var produit = 0.0, na = 0.0, nb = 0.0
    for k in 0..<a.count {
        produit += Double(a[k]) * Double(b[k])
        na += Double(a[k]) * Double(a[k])
        nb += Double(b[k]) * Double(b[k])
    }
    guard na > 0, nb > 0 else { return nil }
    return produit / (na.squareRoot() * nb.squareRoot())
}

let scenesSensibles: Set<String> = ["reunion", "appel", "media"]

/// Score implicite : la forme, le contenu, la pause et l'échange en cours, fortement baissé si une
/// autre voix vient de parler. Sans avis du modèle, le contenu ne vaut que la moitié de la forme.
public func scoreAdressage(_ i: IndicesAdressage) -> Double {
    let contenu = i.modeleLocal ?? i.forme * 0.5
    var score = 0.30 * i.forme + 0.35 * contenu + 0.15 * i.pause + (i.echangeNova ? 0.20 : 0)
    if i.autreVoix { score *= 0.35 }
    return min(1, max(0, score))
}

private func estPasRomain(_ i: IndicesAdressage, _ r: ReglagesAdressage) -> Bool {
    i.sourceSysteme || (i.voixRomain.map { $0 < r.voixRomainMin } ?? false)
}

public func deciderAdressage(_ i: IndicesAdressage, _ r: ReglagesAdressage) -> ResultatAdressage {
    if i.voixNova { return ResultatAdressage(decision: .rien, score: 0, declencheur: .implicite) }
    let explicite = r.declencheurExplicite && i.explicite
    let declencheur: Declencheur = explicite ? .explicite : .implicite
    let score = explicite ? 1 : scoreAdressage(i)

    // Seulement Romain : une autre voix (ou le son d'un appel) qui dit « Nova » reste un doute.
    if estPasRomain(i, r) {
        return ResultatAdressage(decision: explicite ? .carte : .rien, score: score, declencheur: declencheur)
    }
    if explicite { return ResultatAdressage(decision: .parler, score: score, declencheur: declencheur) }

    var decision: DecisionAdressage = score >= r.seuilParler ? .parler : score >= r.seuilCarte ? .carte : .rien
    if decision == .parler {
        let locuteurIncertain = i.voixRomain == nil
        let sceneSensible = scenesSensibles.contains(i.scene) && score < r.seuilSceneSensible
        if locuteurIncertain || sceneSensible { decision = .carte }
    }
    return ResultatAdressage(decision: decision, score: score, declencheur: declencheur)
}

/// Le modèle local n'est appelé que pour une phrase vraiment candidate, parce que chaque appel
/// réveille le serveur de tri et le garde chargé (plusieurs Go) : voix de Romain confirmée par
/// l'empreinte, aucune autre voix récente, pause présente, forme de demande déjà probable, et pas
/// de déclencheur explicite. Sinon les indices rapides tranchent seuls (au mieux une carte).
public func fautAppelerModele(_ i: IndicesAdressage, _ r: ReglagesAdressage) -> Bool {
    if i.voixNova || i.sourceSysteme || i.autreVoix { return false }
    if r.declencheurExplicite && i.explicite { return false }
    guard let voix = i.voixRomain, voix >= r.voixRomainMin else { return false }
    return i.pause >= 0.5 && i.forme >= 0.5
}

// MARK: - Vocatif

/// Variantes de « Nova » que sort la transcription.
let appelsNova: Set<String> = ["nova", "novak", "novah", "novas", "nowa", "novaa"]
private let interjections: Set<String> = ["dis", "hey", "he", "eh", "ok", "okay", "oh", "salut", "bonjour", "allo", "alors", "bon", "ecoute"]

/// Mots normalisés, avec « no va » (nova coupé en deux par la transcription) recollé.
func motsAvecNova(_ texte: String) -> [String] {
    var liste = mots(texte)
    var i = 0
    while i + 1 < liste.count {
        if liste[i] == "no" && liste[i + 1] == "va" {
            liste.replaceSubrange(i...i + 1, with: ["nova"])
        }
        i += 1
    }
    return liste
}

/// « Nova » en vocatif : premier mot (éventuellement après une interjection) ou dernier mot.
public func estVocatifNova(_ texte: String) -> Bool {
    let liste = motsAvecNova(texte)
    guard let premier = liste.first, let dernier = liste.last else { return false }
    if appelsNova.contains(premier) || appelsNova.contains(dernier) { return true }
    return liste.count >= 2 && interjections.contains(premier) && appelsNova.contains(liste[1])
}

// MARK: - Forme

private let interrogatifs: Set<String> = ["quel", "quelle", "quels", "quelles", "qui", "quoi", "ou", "quand", "comment", "pourquoi", "combien", "lequel", "laquelle"]
private let debutsDemande: [[String]] = [
    ["est", "ce", "que"], ["est", "ce", "qu"], ["qu", "est", "ce"], ["c", "est", "quoi"],
    ["tu", "peux"], ["tu", "pourrais"], ["vous", "pouvez"], ["vous", "pourriez"], ["tu", "sais"],
    ["je", "voudrais"], ["j", "aimerais"], ["il", "me", "faut"], ["j", "ai", "besoin"], ["je", "veux"],
]
/// Verbes d'action courants à l'impératif en tête de phrase.
private let imperatifs: Set<String> = [
    "ajoute", "cree", "note", "envoie", "mets", "lance", "ouvre", "cherche", "trouve", "rappelle", "dis",
    "donne", "montre", "lis", "ecris", "programme", "supprime", "annule", "appelle", "reserve", "verifie",
    "calcule", "traduis", "resume", "explique", "raconte", "joue", "eteins", "allume", "regle", "fais", "prends",
]
private let inversion = try! NSRegularExpression(pattern: "\\b\\p{L}+-(t-)?(tu|vous|il|elle|on|ils|elles)\\b", options: [.caseInsensitive])
private let imperatifPronom = try! NSRegularExpression(pattern: "\\b\\p{L}+-(moi|nous|le|la|les|lui|leur|en|y)\\b", options: [.caseInsensitive])

/// Question ou demande, jugée sur des marques générales du français : point d'interrogation,
/// interrogatif ou tournure de demande en tête, inversion sujet-verbe, impératif.
public func formeDemande(_ texte: String) -> Double {
    let brut = texte.trimmingCharacters(in: .whitespacesAndNewlines)
    if brut.hasSuffix("?") { return 1 }
    let liste = mots(brut)
    guard let premier = liste.first else { return 0 }
    if interrogatifs.contains(premier) { return 0.9 }
    if debutsDemande.contains(where: { Array(liste.prefix($0.count)) == $0 }) { return 0.9 }
    let plage = NSRange(brut.startIndex..., in: brut)
    if inversion.firstMatch(in: brut, range: plage) != nil { return 0.8 }
    if imperatifPronom.firstMatch(in: brut, range: plage) != nil { return 0.75 }
    if imperatifs.contains(premier) { return 0.7 }
    return 0
}

// MARK: - Voix de Nova

/// Second filet contre la voix de Nova : une phrase d'au moins trois mots presque entièrement faite
/// des mots que Nova vient de dire (recouvrement d'au moins 80 %).
public func estVoixNovaParRecouvrement(_ texte: String, dernierTexteNova: String) -> Bool {
    mots(texte).count >= 3 && partDansVoixNova(texte, voixNova: dernierTexteNova) >= 0.8
}

// MARK: - Plages de temps

/// Plages pendant lesquelles un état a duré (dictée en cours, voix de Nova en cours). Un tour est
/// jugé sur le moment où il a été dit, pas sur celui où il est traité : la transcription peut
/// prendre du retard sur la parole.
public struct Plages: Equatable {
    private var plages: [(debut: Date, fin: Date?)] = []

    public init() {}

    public static func == (a: Plages, b: Plages) -> Bool {
        a.plages.map(\.debut) == b.plages.map(\.debut) && a.plages.map(\.fin) == b.plages.map(\.fin)
    }

    public var ouverte: Bool { plages.last.map { $0.fin == nil } ?? false }

    public mutating func ouvrir(_ date: Date) {
        guard !ouverte else { return }
        plages.append((date, nil))
    }

    public mutating func fermer(_ date: Date) {
        guard ouverte else { return }
        plages[plages.count - 1].fin = date
    }

    /// Le tour [debut, fin] touche-t-il une plage prolongée de `marge` secondes après sa fin ?
    public func chevauche(_ debut: Date, _ fin: Date, marge: Double) -> Bool {
        plages.contains { plage in
            plage.debut <= fin && (plage.fin.map { $0.addingTimeInterval(marge) >= debut } ?? true)
        }
    }

    /// Fin de la dernière plage (maintenant si elle dure encore), nil s'il n'y en a jamais eu.
    public func derniereFin(maintenant: Date) -> Date? {
        guard let derniere = plages.last else { return nil }
        return derniere.fin ?? maintenant
    }

    public mutating func oublierAvant(_ date: Date) {
        plages.removeAll { plage in plage.fin.map { $0 < date } ?? false }
    }
}

/// Attente de l'avis du modèle local pour l'adressage : 8 s, 15 s quand le serveur dort (il recharge
/// alors le modèle). Au-delà, les indices rapides décident seuls.
public func limiteAttenteModele(dort: Bool?) -> TimeInterval {
    dort == true ? 15 : 8
}
