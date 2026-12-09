import Foundation

/// The list of active sessions on the watch, read when the list is shown (and on "Actualiser").
@MainActor
final class NovaSessionsModele: ObservableObject {
    @Published private(set) var sessions: [NovaSessionResume] = []
    @Published private(set) var erreur: String?
    @Published private(set) var charge = false

    private let client: NovaDistantClient
    private let demo: Bool

    init(client: NovaDistantClient = NovaDistantClient(acces: NovaTrousseau.lire), demo: Bool = false) {
        self.client = client
        self.demo = demo
        if demo {
            let maintenant = Date().timeIntervalSince1970 * 1000
            sessions = [
                .init(id: "d1", titre: "Lexium : mise en ligne du site", machine: "DESKTOP-RNU4KGO", etat: .repond, majA: maintenant - 30_000),
                .init(id: "d2", titre: "Ostrelune : chapitre 3", machine: "MacBook-Air-de-Romain", etat: .bloquee, majA: maintenant - 120_000),
                .init(id: "d3", titre: "BluritService : crédits en Mo", machine: "MacBook-Air-de-Romain", etat: .attend, majA: maintenant - 900_000),
            ]
            charge = true
        }
    }

    func charger() async {
        guard !demo else { return }
        do {
            let lues = try await client.sessions()
            if lues != sessions { sessions = lues }
            erreur = nil
        } catch let probleme as NovaDistantErreur {
            erreur = probleme.phrase
        } catch {
            erreur = "Nova n'a pas pu répondre : \(error.localizedDescription)"
        }
        charge = true
    }
}
