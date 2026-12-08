import Foundation

/// A Nova message made readable on a watch: the 🔊 line (what the voice says) apart, light Markdown
/// removed. Mirrors what the app reads aloud in Nova summary mode (only the reply's 🔊 line).
struct NovaReponseLue: Equatable {
    /// The text without its 🔊 lines, Markdown simplified.
    let texte: String
    /// The last 🔊 line, without the marker. Nil when the message has none.
    let parole: String?

    init(texte brut: String) {
        var parole: String?
        var lignes: [String] = []
        for ligne in brut.components(separatedBy: .newlines) {
            let nette = ligne.trimmingCharacters(in: .whitespaces)
            if nette.hasPrefix("🔊") {
                let dite = nette.dropFirst().trimmingCharacters(in: .whitespaces)
                if !dite.isEmpty { parole = dite }
                continue
            }
            lignes.append(Self.simplifier(ligne))
        }
        self.parole = parole
        self.texte = Self.resserrer(lignes)
    }

    /// At most `maximum` characters, cut on a word, with an ellipsis.
    func court(maximum: Int = 280) -> String {
        guard texte.count > maximum else { return texte }
        let debut = texte.prefix(maximum)
        let coupe = debut.lastIndex(where: { $0 == " " || $0 == "\n" }).map { debut[..<$0] } ?? debut
        return coupe.trimmingCharacters(in: .whitespacesAndNewlines) + "…"
    }

    private static func simplifier(_ ligne: String) -> String {
        var texte = ligne.trimmingCharacters(in: .whitespaces)
        if let titre = texte.range(of: #"^#{1,6}\s+"#, options: .regularExpression) { texte.removeSubrange(titre) }
        if let puce = texte.range(of: #"^[-*+]\s+"#, options: .regularExpression) { texte.replaceSubrange(puce, with: "• ") }
        texte = texte.replacingOccurrences(of: #"\[([^\]]+)\]\([^)]*\)"#, with: "$1", options: .regularExpression)
        texte = texte.replacingOccurrences(of: #"(\*\*|__|\*|_|`)"#, with: "", options: .regularExpression)
        return texte
    }

    /// Trims, and keeps at most one blank line in a row.
    private static func resserrer(_ lignes: [String]) -> String {
        var sortie: [String] = []
        for ligne in lignes {
            if ligne.isEmpty, sortie.last?.isEmpty ?? true { continue }
            sortie.append(ligne)
        }
        while sortie.last?.isEmpty == true { sortie.removeLast() }
        return sortie.joined(separator: "\n")
    }
}
