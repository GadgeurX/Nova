import Foundation

/// Tout ce que le Mac sait au moment d'un tour de parole. La scène se déduit de la combinaison de
/// ces indices, jamais d'une règle propre à un exemple.
public struct IndicesScene: Equatable {
    public var source: String = "micro"
    public var dicteeEnCours = false
    /// Appli d'appel active avec un tap audio système en cours.
    public var appelActif = false
    public var reunionCalendrier = false
    public var transcriptionInventee = false
    /// Scores SoundAnalysis (0 à 1) sur l'audio du tour.
    public var musique = 0.0
    public var rires = 0.0
    public var applaudissements = 0.0
    public var foule = 0.0
    /// Le Mac lui-même joue de l'audio d'une appli de vidéo ou de musique.
    public var sortieMediaMac = false
    /// Durée de parole continue sans vraie pause autour de ce tour (s).
    public var paroleContinue = 0.0
    /// Locuteurs distincts entendus dans les deux dernières minutes.
    public var locuteursRecents = 1
    /// Ce locuteur n'a été entendu que dans un passage continu récent (voix jamais entendue ailleurs).
    public var voixInconnueAilleurs = false
    /// Temps de parole du même locuteur seul, sans autre voix, dans la fenêtre récente (s).
    public var monologue = 0.0

    public init() {}
}

public struct Scene: Equatable {
    public let valeur: String
    public let confiance: Double
}

/// Score « télé, vidéo, musique, podcast » de 0 à 1, à partir d'indices indépendants.
public func scoreMedia(_ i: IndicesScene) -> Double {
    var score = 0.0
    score += min(1, i.musique) * 0.55
    score += min(1, max(i.rires, i.applaudissements)) * 0.35
    score += min(1, i.foule) * 0.15
    if i.sortieMediaMac { score += 0.35 }
    // Débit continu sans tour de parole : une émission ne marque pas de pause.
    if i.paroleContinue >= 45 { score += 0.2 } else if i.paroleContinue >= 25 { score += 0.1 }
    if i.voixInconnueAilleurs { score += 0.15 }
    if i.locuteursRecents >= 4 { score += 0.1 }
    return min(1, score)
}

public func classerScene(_ i: IndicesScene) -> Scene {
    if i.transcriptionInventee {
        return Scene(valeur: "bruit", confiance: 0.8)
    }
    if i.dicteeEnCours && i.source == "micro" {
        return Scene(valeur: "adresse_nova", confiance: 0.95)
    }
    if i.appelActif {
        return Scene(valeur: "appel", confiance: i.source == "systeme" ? 0.95 : 0.85)
    }
    let media = scoreMedia(i)
    if media >= 0.5 {
        return Scene(valeur: "media", confiance: arrondi(min(0.95, 0.4 + media * 0.55)))
    }
    if i.reunionCalendrier {
        return Scene(valeur: "reunion", confiance: i.locuteursRecents >= 2 ? 0.8 : 0.65)
    }
    if i.locuteursRecents <= 1 && i.monologue >= 60 {
        let confiance = min(0.85, 0.55 + (i.monologue - 60) / 600)
        return Scene(valeur: "reflexion", confiance: arrondi(confiance))
    }
    return Scene(valeur: "vie_courante", confiance: arrondi(max(0.4, 0.7 - media * 0.5)))
}

private func arrondi(_ x: Double) -> Double { (x * 100).rounded() / 100 }
