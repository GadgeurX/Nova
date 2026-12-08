import Foundation

/// Dialogue avec la partie Rust de l'app : JSON lignes, commandes sur stdin, états sur stdout.
/// Le journal part sur stderr et ne contient jamais le texte transcrit.
private let verrouSortie = NSLock()

func emettre(_ objet: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: objet, options: [.sortedKeys]) else { return }
    verrouSortie.lock()
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data([0x0A]))
    verrouSortie.unlock()
}

private let formatJournal: DateFormatter = {
    let f = DateFormatter()
    f.dateFormat = "yyyy-MM-dd HH:mm:ss"
    return f
}()

func journal(_ message: String) {
    let ligne = "\(formatJournal.string(from: Date())) \(message)\n"
    FileHandle.standardError.write(ligne.data(using: .utf8)!)
}

enum Commande {
    case contexte(ssid: String?, reunion: String?)
    case basculer
    case activer(Bool)
    case dictee(Bool)
    case novaParle(Bool, texte: String?)
    /// Bouton d'une carte « Vous me parliez ? » : Répondre (oui) ou Ignorer (non).
    case adressageRetour(id: String, oui: Bool)
    case etat
    case quitter

    static func lire(_ ligne: String) -> Commande? {
        guard let data = ligne.data(using: .utf8),
              let objet = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let cmd = objet["cmd"] as? String else { return nil }
        switch cmd {
        case "contexte": return .contexte(ssid: objet["ssid"] as? String, reunion: objet["reunion"] as? String)
        case "basculer": return .basculer
        case "activer": return .activer(objet["valeur"] as? Bool ?? false)
        case "dictee": return .dictee(objet["active"] as? Bool ?? false)
        case "nova_parle": return .novaParle(objet["active"] as? Bool ?? false, texte: objet["texte"] as? String)
        case "adressage_retour":
            guard let id = objet["id"] as? String else { return nil }
            return .adressageRetour(id: id, oui: objet["oui"] as? Bool ?? false)
        case "etat": return .etat
        case "quitter": return .quitter
        default: return nil
        }
    }
}

/// Lit stdin ligne par ligne sur un fil à part. Fin de stdin = l'app est partie : on s'arrête.
func ecouterStdin(_ traiter: @escaping (Commande) -> Void) {
    let fil = Thread {
        while let ligne = readLine(strippingNewline: true) {
            if let commande = Commande.lire(ligne) { traiter(commande) }
        }
        traiter(.quitter)
    }
    fil.name = "nova.ecoute.stdin"
    fil.start()
}
