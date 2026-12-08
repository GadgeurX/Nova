import Foundation

/// « Nova, arrête d'écouter » et ses variantes, reconnue sur le texte transcrit localement, avant
/// tout envoi. Le texte qui porte la commande n'est jamais envoyé au PC.
public enum CommandeVocale: Equatable {
    case arreterEcoute
}

private let verbesArret: Set<String> = ["arrete", "arretes", "arreter", "arretez", "stop", "stoppe", "stopper", "coupe", "couper", "cesse", "cesser"]
private let objetsEcoute: Set<String> = ["ecouter", "ecoute", "ecoutes", "ecouteur", "lecoute", "decouter", "mecouter"]

public func detecterCommande(_ texte: String) -> CommandeVocale? {
    let liste = motsAvecNova(texte)
    for (indexAppel, mot) in liste.enumerated() where appelsNova.contains(mot) {
        let suite = liste[(indexAppel + 1)...].prefix(4)
        guard let indexVerbe = suite.firstIndex(where: { verbesArret.contains($0) }) else { continue }
        let apresVerbe = liste[(indexVerbe + 1)...].prefix(4)
        if apresVerbe.contains(where: { objetsEcoute.contains($0) }) {
            return .arreterEcoute
        }
    }
    return nil
}
