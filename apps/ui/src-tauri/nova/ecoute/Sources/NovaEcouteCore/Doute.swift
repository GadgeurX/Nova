import Foundation

/// Nova (Mac) : en cas de doute, Nova joue un petit son et écoute quelques secondes. La phrase
/// suivante de Romain dit si la question lui était adressée. Jugement sur des marques générales :
/// vocatif, acquiescement court, reprise des mêmes mots, ou nouvelle demande (alors jugée par le
/// modèle local).

public enum ReponseAuDoute: Equatable {
    /// « oui », « vas-y », « Nova ? »... : la question en doute part telle quelle.
    case confirmation
    /// Même demande reformulée ou précisée : la question part avec la précision.
    case reformulation
    /// Une autre demande, sans mots communs : au modèle local de dire si elle s'adresse à Nova.
    case aJugerParLeModele
    /// Rien à voir, ou un refus : Nova abandonne sans rien dire.
    case sansRapport
}

private let remplissage: Set<String> = ["euh", "heu", "bah", "ben", "bon", "alors", "ah", "oh", "eh", "hum", "hmm", "mmh", "beh", "bin"]
private let negations: Set<String> = ["non", "nan", "no", "nope", "pas", "laisse", "annule", "oublie", "stop", "jamais", "rien"]
/// Acquiescements courants, en français et en anglais (mots normalisés).
private let acquiescements: [[String]] = [
    ["oui"], ["ouais"], ["ouai"], ["ouaip"], ["ouep"], ["yes"], ["yeah"], ["yep"], ["yup"], ["ok"], ["okay"], ["oke"],
    ["d", "accord"], ["dac"], ["vas", "y"], ["va", "y"], ["allez", "y"], ["allez"], ["go"], ["vas", "y", "go"],
    ["s", "il", "te", "plait"], ["s", "il", "vous", "plait"], ["stp"], ["svp"], ["please"], ["bien", "sur"], ["sure"],
    ["of", "course"], ["carrement"], ["exactement"], ["absolument"], ["volontiers"], ["je", "veux", "bien"],
    ["c", "est", "ca"], ["voila"], ["tout", "a", "fait"], ["parfait"], ["merci"], ["reponds"], ["reponds", "moi"],
    ["dis", "moi"], ["oui", "merci"], ["right"], ["exactly"], ["do", "it"], ["go", "ahead"],
]
private let motsVides: Set<String> = [
    "les", "des", "une", "aux", "dans", "pour", "par", "sur", "avec", "que", "qui", "quoi", "quel", "quelle", "quels",
    "quelles", "est", "ces", "cet", "cette", "elle", "ils", "elles", "vous", "nous", "moi", "toi", "mon", "mes", "ton",
    "tes", "son", "ses", "pas", "plus", "fait", "faire", "vais", "peux", "peut", "tout", "tous", "mais", "donc", "car",
    "comme", "quand", "comment", "est", "suis", "sont", "etre", "avoir", "ont", "avait", "voulais", "veux", "dire",
    "the", "and", "for", "you", "what",
]

private func motsDeContenu(_ liste: [String]) -> [String] {
    liste.filter { $0.count >= 3 && !motsVides.contains($0) && !appelsNova.contains($0) }
}

/// Tous les mots (hors remplissage) sont couverts par des acquiescements, et il y en a peu.
private func estAcquiescement(_ liste: [String]) -> Bool {
    let utiles = liste.filter { !remplissage.contains($0) }
    guard !utiles.isEmpty, utiles.count <= 6 else { return false }
    var i = 0
    while i < utiles.count {
        let longueur = acquiescements
            .filter { Array(utiles[i...].prefix($0.count)) == $0 }
            .map(\.count).max() ?? 0
        guard longueur > 0 else { return false }
        i += longueur
    }
    return true
}

public func jugerReponseAuDoute(doute: String, reponse: String) -> ReponseAuDoute {
    let liste = motsAvecNova(reponse)
    guard !liste.isEmpty else { return .sansRapport }
    if liste.contains(where: negations.contains) { return .sansRapport }
    let contenu = motsDeContenu(liste)
    if estVocatifNova(reponse) {
        return contenu.count >= 3 ? .reformulation : .confirmation
    }
    if estAcquiescement(liste.filter { !appelsNova.contains($0) }) { return .confirmation }
    let contenuDoute = Set(motsDeContenu(mots(doute)))
    if !contenu.isEmpty, !contenuDoute.isEmpty {
        let communs = Set(contenu).intersection(contenuDoute).count
        if Double(communs) / Double(min(Set(contenu).count, contenuDoute.count)) >= 0.5 { return .reformulation }
    }
    if formeDemande(reponse) >= 0.7 { return .aJugerParLeModele }
    return .sansRapport
}

/// Ce qui part à Nova : la question en doute, suivie de la reformulation quand elle précise.
public func texteConfirme(doute: String, reponse: String, jugement: ReponseAuDoute) -> String {
    switch jugement {
    case .reformulation, .aJugerParLeModele: return "\(doute)\n\(reponse)"
    case .confirmation, .sansRapport: return doute
    }
}

/// La réponse vient-elle de Romain ? Sur un tour d'au moins 1,5 s (seuil des empreintes envoyées au
/// PC), l'empreinte décide. Une réponse plus courte donne une empreinte peu fiable : il suffit
/// qu'elle vienne de la même voix (diarisation) que la question en doute, ou que l'empreinte la
/// reconnaisse quand même.
public func estReponseDeRomain(voixRomain: Double?, memeLocuteur: Bool, duree: Double, voixRomainMin: Double) -> Bool {
    if let voix = voixRomain, duree >= 1.5 { return voix >= voixRomainMin }
    return memeLocuteur || (voixRomain.map { $0 >= voixRomainMin } ?? false)
}
