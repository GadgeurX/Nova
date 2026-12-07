import Foundation
import NaturalLanguage

/// Vrai si le texte ressemble à du français (ou est trop court pour en juger). Sert à repérer
/// Parakeet qui part dans une autre langue : sa langue ne peut pas être imposée, celle de Whisper si.
public func estProbablementFrancais(_ texte: String) -> Bool {
    guard mots(texte).count >= 4 else { return true }
    let reconnaisseur = NLLanguageRecognizer()
    reconnaisseur.processString(texte)
    let hypotheses = reconnaisseur.languageHypotheses(withMaximum: 3)
    return (hypotheses[.french] ?? 0) >= 0.5
}
