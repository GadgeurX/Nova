import Foundation
import NovaEcouteCore

/// Envoi par lots : chaque événement est d'abord rangé dans la file SQLite (texte seulement), puis
/// la file part dans l'ordre. PC injoignable : la file attend le prochain passage.
actor Expediteur {
    private let file: FileEnvoi
    private let cerveau: Cerveau
    private let encodeur = JSONEncoder()
    private(set) var envoyes = 0
    private(set) var derniereErreur: String?
    private var prochainEssai = Date.distantPast
    private var echecs = 0

    init(file: FileEnvoi, cerveau: Cerveau) {
        self.file = file
        self.cerveau = cerveau
        encodeur.outputFormatting = [.withoutEscapingSlashes]
    }

    func ajouter(_ evenements: [Evenement]) {
        let elements = evenements.compactMap { e -> (sourceId: String, json: String)? in
            guard let data = try? encodeur.encode(e), let json = String(data: data, encoding: .utf8) else { return nil }
            return (e.source_id, json)
        }
        do {
            try file.ajouter(elements)
        } catch {
            journal("file d'attente : écriture impossible : \(error.localizedDescription)")
        }
    }

    /// Fin d'un appel : rangée dans la même file, partie dans l'ordre avec les segments.
    func ajouter(_ marqueur: MarqueurFinAppel) {
        guard let data = try? encodeur.encode(marqueur), let json = String(data: data, encoding: .utf8) else { return }
        do {
            try file.ajouter([(marqueur.source_id, json)])
        } catch {
            journal("file d'attente : écriture impossible : \(error.localizedDescription)")
        }
    }

    var enAttente: Int { file.compte() }

    /// Vide la file dans l'ordre. Rend vrai si tout est parti.
    @discardableResult
    func vider(force: Bool = false) async -> Bool {
        if !force && Date() < prochainEssai { return false }
        while true {
            let lot = file.premiers(50)
            if lot.isEmpty {
                echecs = 0
                return true
            }
            do {
                let reponse = try await cerveau.envoyer(lot.map(\.json))
                for (sourceId, raison) in reponse.rejets {
                    journal("PC : événement \(sourceId) rejeté (\(raison))")
                }
                file.retirer(lot.map(\.id))
                envoyes += reponse.acceptes
                derniereErreur = nil
                echecs = 0
            } catch {
                echecs += 1
                derniereErreur = error.localizedDescription
                // 10 s, 20 s, 40 s... jusqu'à 5 min entre deux essais.
                prochainEssai = Date().addingTimeInterval(min(300, 10 * pow(2, Double(min(echecs, 5)))))
                journal("envoi au PC impossible (\(lot.count) en attente dans ce lot) : \(error.localizedDescription)")
                return false
            }
        }
    }
}
