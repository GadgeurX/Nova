import Foundation

/// Part des mots d'un segment que l'on retrouve dans ce que Nova vient de dire. Un segment capté
/// par le micro pendant que Nova parle et presque entièrement fait de ses mots n'est que son écho.
public func partDansVoixNova(_ texte: String, voixNova: String) -> Double {
    let segment = mots(texte)
    guard !segment.isEmpty else { return 0 }
    let reference = Set(mots(voixNova))
    guard !reference.isEmpty else { return 0 }
    let communs = segment.filter { reference.contains($0) }.count
    return Double(communs) / Double(segment.count)
}

public func estEchoDeNova(_ texte: String, voixNova: String) -> Bool {
    partDansVoixNova(texte, voixNova: voixNova) >= 0.6
}
