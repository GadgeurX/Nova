import Foundation
import NovaEcouteCore

/// Le modèle local du Mac (llama-server lancé par l'agent launchd `fr.gadgeurx.nova.llm`) juge la
/// forme et le contenu d'une phrase pour l'adressage. Adresse, port et clé sont lus dans la
/// définition de l'agent, qui reste leur seule source. Rien ne part hors du Mac.
final class ModeleLocal {
    struct Avis {
        let demande: Double
        let pourAssistant: Double
    }

    private let definition = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("Library/LaunchAgents/fr.gadgeurx.nova.llm.plist")
    private var acces: (url: URL, cle: String?)?
    private let session: URLSession

    init() {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 20
        configuration.waitsForConnectivity = false
        session = URLSession(configuration: configuration)
    }

    /// Le serveur dort-il (`--sleep-idle-seconds`) ? `/props` le dit sans le réveiller. Nil si
    /// la question reste sans réponse.
    private func dort(_ acces: (url: URL, cle: String?)) async -> Bool? {
        guard let url = URL(string: "/props", relativeTo: acces.url)?.absoluteURL else { return nil }
        var requete = URLRequest(url: url, timeoutInterval: 1)
        if let cle = acces.cle { requete.setValue("Bearer \(cle)", forHTTPHeaderField: "Authorization") }
        guard let (data, _) = try? await session.data(for: requete),
              let objet = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        return (objet["is_sleeping"] as? NSNumber)?.boolValue
    }

    private func lireAcces() -> (url: URL, cle: String?)? {
        if let acces { return acces }
        guard let data = try? Data(contentsOf: definition),
              let plist = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any],
              let arguments = plist["ProgramArguments"] as? [String] else { return nil }
        func valeur(_ option: String) -> String? {
            guard let i = arguments.firstIndex(of: option), i + 1 < arguments.count else { return nil }
            return arguments[i + 1]
        }
        let hote = valeur("--host") ?? "127.0.0.1"
        let port = valeur("--port") ?? "8080"
        guard let url = URL(string: "http://\(hote):\(port)/v1/chat/completions") else { return nil }
        acces = (url, valeur("--api-key"))
        return acces
    }

    private static let consigne = """
    Tu juges une phrase captée par un micro dans une pièce où se trouvent Romain et son assistant vocal \
    (Nova). Réponds en JSON. demande : la phrase est-elle une question ou une demande (0 à 1). \
    pour_assistant : la phrase s'adresse-t-elle à l'assistant plutôt qu'à une personne présente (0 à 1) : \
    demande d'information, d'action sur ses outils (agenda, rappels, notes, messages, fichiers), de \
    mémoire, de calcul. Une phrase qui suppose une personne présente (geste, objet partagé dans la \
    pièce, prénom d'une personne présente, réponse à ce qu'une autre voix vient de dire) vaut peu. \
    Une remarque, un juron ou une pensée à voix haute vaut peu.
    """

    private static let schema: [String: Any] = [
        "type": "object",
        "properties": ["demande": ["type": "number"], "pour_assistant": ["type": "number"]],
        "required": ["demande", "pour_assistant"],
        "additionalProperties": false,
    ]

    /// `contexte` : les dernières lignes de la conversation, locuteurs anonymisés. Nil si le modèle
    /// ne répond pas (le moteur décide alors sans lui, donc dans le doute).
    func juger(phrase: String, contexte: [String]) async -> Avis? {
        guard let acces = lireAcces() else {
            journal("adressage : modèle local introuvable (\(definition.lastPathComponent))")
            return nil
        }
        let utilisateur = "Conversation récente :\n\(contexte.isEmpty ? "(aucune)" : contexte.joined(separator: "\n"))\n\nPhrase : « \(phrase) »"
        let corps: [String: Any] = [
            "messages": [["role": "system", "content": ModeleLocal.consigne], ["role": "user", "content": utilisateur]],
            "temperature": 0,
            "max_tokens": 60,
            "response_format": ["type": "json_schema", "json_schema": ["name": "adressage", "strict": true, "schema": ModeleLocal.schema]],
        ]
        // 8 s, 15 s si le serveur dort et doit recharger le modèle ; au-delà, les indices rapides
        // décident seuls.
        let endormi = await dort(acces)
        var requete = URLRequest(url: acces.url, timeoutInterval: limiteAttenteModele(dort: endormi))
        requete.httpMethod = "POST"
        requete.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let cle = acces.cle { requete.setValue("Bearer \(cle)", forHTTPHeaderField: "Authorization") }
        requete.httpBody = try? JSONSerialization.data(withJSONObject: corps)
        do {
            let (data, reponse) = try await session.data(for: requete)
            let code = (reponse as? HTTPURLResponse)?.statusCode ?? 0
            guard code == 200,
                  let objet = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let choix = (objet["choices"] as? [[String: Any]])?.first,
                  let contenu = (choix["message"] as? [String: Any])?["content"] as? String,
                  let avis = try JSONSerialization.jsonObject(with: Data(contenu.utf8)) as? [String: Any],
                  let demande = (avis["demande"] as? NSNumber)?.doubleValue,
                  let pour = (avis["pour_assistant"] as? NSNumber)?.doubleValue
            else {
                journal("adressage : réponse du modèle local illisible (HTTP \(code))")
                self.acces = nil
                return nil
            }
            return Avis(demande: min(1, max(0, demande)), pourAssistant: min(1, max(0, pour)))
        } catch {
            journal("adressage : modèle local injoignable\(endormi == true ? " (réveil)" : "") : \(error.localizedDescription)")
            self.acces = nil
            return nil
        }
    }
}
