import AVFoundation
import Foundation

/// The watch screen state: the Nova conversation, read from the PC while the app is on screen.
@MainActor
final class NovaMontreModele: ObservableObject {
    enum Phase: Equatable {
        case chargement
        case nonJumele
        case pret
        case erreur(String)
    }

    @Published private(set) var phase: Phase = .chargement
    @Published private(set) var conversation: NovaConversation?
    /// The message just dictated, shown until the PC lists it.
    @Published private(set) var envoiEnCours: String?

    private let client: NovaDistantClient
    private let demo: Bool
    private var suivi: Task<Void, Never>?
    private let voix = AVSpeechSynthesizer()

    init(client: NovaDistantClient = NovaDistantClient(acces: NovaTrousseau.lire), demo: Bool = false) {
        self.client = client
        self.demo = demo
    }

    var etat: NovaConversation.Etat { envoiEnCours != nil ? .repond : (conversation?.etat ?? .attend) }

    /// Reads the conversation, then keeps following it while Nova is busy. Stopped by `arreter()`
    /// (screen hidden) and replaced by each new call.
    func suivre() {
        guard !demo else { return }
        suivi?.cancel()
        suivi = Task { [weak self] in
            guard let self else { return }
            var attendre = 0
            while !Task.isCancelled {
                do {
                    let lue = try await client.conversation(attendre: attendre)
                    guard !Task.isCancelled else { return }
                    appliquer(lue)
                    guard lue.etat == .repond || lue.etat == .releve else { return }
                    attendre = 25
                } catch let erreur as NovaDistantErreur {
                    guard !Task.isCancelled else { return }
                    phase = erreur == .nonJumele ? .nonJumele : .erreur(erreur.phrase)
                    envoiEnCours = nil
                    return
                } catch {
                    return
                }
            }
        }
    }

    func arreter() {
        suivi?.cancel()
        suivi = nil
    }

    func envoyer(_ texte: String) {
        let net = texte.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !net.isEmpty, !demo else { return }
        envoiEnCours = net
        Task {
            do {
                try await client.envoyer(texte: net)
                suivre()
            } catch let erreur as NovaDistantErreur {
                envoiEnCours = nil
                phase = .erreur(erreur.phrase)
            }
        }
    }

    func nouvelleSession(premierMessage: String?) {
        guard !demo else { return }
        Task {
            do {
                try await client.nouvelleSession(premierMessage: premierMessage)
                suivre()
            } catch let erreur as NovaDistantErreur {
                phase = .erreur(erreur.phrase)
            }
        }
    }

    func lireAVoixHaute(_ texte: String) {
        voix.stopSpeaking(at: .immediate)
        let enonce = AVSpeechUtterance(string: texte)
        enonce.voice = AVSpeechSynthesisVoice(language: "fr-FR")
        voix.speak(enonce)
    }

    /// The pairing handed over by the iPhone (WatchConnectivity).
    func jumelageRecu() {
        phase = .chargement
        suivre()
    }

    private func appliquer(_ lue: NovaConversation) {
        if let envoye = envoiEnCours, lue.messages.contains(where: { $0.role == .utilisateur && $0.texte.trimmingCharacters(in: .whitespacesAndNewlines) == envoye }) {
            envoiEnCours = nil
        }
        if lue.etat != .repond { envoiEnCours = nil }
        if conversation != lue { conversation = lue }
        if phase != .pret { phase = .pret }
        NovaInstantane.publier(lue.instantane)
    }

    // MARK: Demo (simulator screenshots only: launch argument -NovaDemo)

    static func demonstration() -> NovaMontreModele {
        let modele = NovaMontreModele(demo: true)
        let maintenant = Date().timeIntervalSince1970 * 1000
        modele.conversation = NovaConversation(session: "demo", titre: "Nova", etat: .attend, messages: [
            .init(id: "1", role: .utilisateur, texte: "Où en est la mise en ligne du site Lexium ?", a: maintenant - 240_000),
            .init(id: "2", role: .nova, texte: "La préproduction est à jour et les tests passent. Il reste la bannière cookies à valider avant la mise en ligne.\n🔊 Tout est prêt, il reste la bannière cookies.", a: maintenant - 200_000),
            .init(id: "3", role: .utilisateur, texte: "Valide-la et mets en ligne ce soir.", a: maintenant - 60_000),
            .init(id: "4", role: .nova, texte: "C'est noté : je valide la bannière et je programme la mise en ligne à 20 h.\n🔊 Mise en ligne programmée à 20 h.", a: maintenant - 20_000),
        ])
        modele.phase = .pret
        return modele
    }
}
