import Foundation

/// Phrases que Whisper invente sur du silence ou du bruit (formules de fin de vidéo, génériques de
/// sous-titrage). Comparées sous forme normalisée.
private let formulesInventees = [
    "sous titres realises par",
    "sous titrage",
    "sous titres par",
    "amara org",
    "merci d avoir regarde",
    "merci de votre attention",
    "abonnez vous",
    "n oubliez pas de vous abonner",
    "a bientot pour une nouvelle video",
    "c est la fin de cette video",
    "merci a tous et a la prochaine",
    "societe radio canada",
]

/// Vrai pour une transcription vide, inventée ou sans rapport avec la durée de l'audio : la scène
/// devient alors `bruit`.
public func estHallucination(_ texte: String, duree: Double) -> Bool {
    let liste = mots(texte)
    if liste.isEmpty { return true }
    let normal = liste.joined(separator: " ")
    if formulesInventees.contains(where: { normal.contains($0) }) && liste.count <= 16 { return true }
    if ["musique", "applaudissements", "rires", "silence", "bruit"].contains(normal) { return true }
    // Une parole humaine dépasse rarement 25 caractères par seconde.
    if duree > 0 && Double(normal.count) / duree > 30 { return true }
    // Boucle de répétition : peu de mots différents sur un long texte.
    if liste.count >= 8 {
        let distincts = Set(liste).count
        if Double(distincts) / Double(liste.count) < 0.3 { return true }
    }
    return false
}
