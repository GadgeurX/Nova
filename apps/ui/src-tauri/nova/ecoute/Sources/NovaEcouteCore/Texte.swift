import Foundation

/// Texte ramené à une forme comparable : minuscules, sans accents, ponctuation remplacée par des
/// espaces, espaces regroupés. Sert à la commande vocale, au repérage des hallucinations et à
/// l'écho de la voix de Nova.
public func normaliser(_ texte: String) -> String {
    let sansAccents = texte.folding(options: [.diacriticInsensitive, .caseInsensitive, .widthInsensitive], locale: Locale(identifier: "fr_FR"))
    var sortie = ""
    sortie.reserveCapacity(sansAccents.count)
    for scalaire in sansAccents.lowercased().unicodeScalars {
        if CharacterSet.alphanumerics.contains(scalaire) {
            sortie.unicodeScalars.append(scalaire)
        } else {
            sortie.append(" ")
        }
    }
    return sortie.split(separator: " ").joined(separator: " ")
}

public func mots(_ texte: String) -> [String] {
    normaliser(texte).split(separator: " ").map(String.init)
}
