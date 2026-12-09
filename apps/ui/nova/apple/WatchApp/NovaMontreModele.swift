import AVFoundation
import Foundation

/// One conversation on the watch: the Nova conversation (`session` nil, the coordinator) or another
/// active session, read from the PC while it is on screen, with dictation.
@MainActor
final class NovaMontreModele: ObservableObject {
    enum Phase: Equatable {
        case chargement
        case nonJumele
        case pret
        case erreur(String)
    }

    enum Dictee: Equatable {
        case aucune
        /// The watch records: one more tap sends.
        case ecoute
        /// Whisper transcribes on the PC.
        case transcription
    }

    @Published private(set) var phase: Phase = .chargement
    @Published private(set) var conversation: NovaConversation?
    /// The message just dictated, shown until the PC lists it.
    @Published private(set) var envoiEnCours: String?
    @Published private(set) var dictee: Dictee = .aucune

    /// nil: the Nova conversation (coordinator). Else another session of the account.
    let session: String?
    private let client: NovaDistantClient
    private let demo: Bool
    private var suivi: Task<Void, Never>?
    private let voix = AVSpeechSynthesizer()
    private let enregistreur = NovaEnregistreur()

    init(session: String? = nil, client: NovaDistantClient = NovaDistantClient(acces: NovaTrousseau.lire), demo: Bool = false) {
        self.session = session
        self.client = client
        self.demo = demo
    }

    var estNova: Bool { session == nil }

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
                    let lue = try await client.conversation(session: session, attendre: attendre)
                    guard !Task.isCancelled else { return }
                    appliquer(lue)
                    guard lue.etat == .repond || lue.etat == .releve else { return }
                    attendre = 25
                } catch let erreur as NovaDistantErreur {
                    guard !Task.isCancelled else { return }
                    signaler(erreur)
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
                try await client.envoyer(texte: net, session: session)
                suivre()
            } catch let erreur as NovaDistantErreur {
                signaler(erreur)
            }
        }
    }

    /// One tap starts recording, the next one sends; the PC transcribes (Whisper) and sends the text.
    func basculerDictee() {
        switch dictee {
        case .aucune: demarrerDictee()
        case .ecoute: envoyerDictee()
        case .transcription: break
        }
    }

    func annulerDictee() {
        guard dictee == .ecoute else { return }
        enregistreur.annuler()
        dictee = .aucune
    }

    private func demarrerDictee() {
        guard !demo else { dictee = .ecoute; return }
        voix.stopSpeaking(at: .immediate)
        messageFugace = nil
        dictee = .ecoute
        Task {
            do {
                try await enregistreur.demarrer()
            } catch NovaEnregistreur.Erreur.microRefuse {
                dictee = .aucune
                signaler("Micro refusé. Autorisez-le dans Réglages › Confidentialité › Micro › Nova.")
            } catch {
                dictee = .aucune
                signaler("Impossible d'enregistrer. Réessayez.")
            }
        }
    }

    private func envoyerDictee() {
        guard let audio = enregistreur.terminer(), !audio.isEmpty else {
            dictee = .aucune
            return
        }
        dictee = .transcription
        Task {
            defer { dictee = .aucune }
            do {
                let texte = try await client.envoyerVocal(audio: audio, session: session)
                if !texte.isEmpty { envoiEnCours = texte }
                suivre()
            } catch let erreur as NovaDistantErreur {
                signaler(erreur)
            }
        }
    }

    /// A short notice shown under the conversation (nothing heard, PC too slow), cleared by the next
    /// action or the next successful read.
    @Published var messageFugace: String?

    /// Keeps the last messages on screen when something fails: only a missing pairing, or nothing to
    /// show yet, replaces them with a full-screen explanation.
    private func signaler(_ erreur: NovaDistantErreur) {
        if erreur == .nonJumele {
            envoiEnCours = nil
            phase = .nonJumele
        } else {
            signaler(erreur.phrase)
        }
    }

    private func signaler(_ phrase: String) {
        envoiEnCours = nil
        if conversation != nil { messageFugace = phrase } else { phase = .erreur(phrase) }
    }

    func nouvelleSession(premierMessage: String?) {
        guard !demo else { return }
        Task {
            do {
                try await client.nouvelleSession(premierMessage: premierMessage)
                suivre()
            } catch let erreur as NovaDistantErreur {
                signaler(erreur)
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
        if messageFugace != nil { messageFugace = nil }
        if phase != .pret { phase = .pret }
        if estNova { NovaInstantane.publier(lue.instantane) }
    }

    // MARK: Demo (simulator screenshots only: launch argument -NovaDemo)

    static func demonstration(session: String? = nil) -> NovaMontreModele {
        let modele = NovaMontreModele(session: session, demo: true)
        let maintenant = Date().timeIntervalSince1970 * 1000
        modele.conversation = NovaConversation(session: "demo", titre: "Nova", etat: .attend, messages: [
            .init(id: "1", role: .utilisateur, texte: "Où en est la mise en ligne du site Lexium ?", a: maintenant - 240_000),
            .init(id: "2", role: .nova, texte: "La préproduction est à jour et les tests passent. Il reste la bannière cookies à valider avant la mise en ligne.\n🔊 Tout est prêt, il reste la bannière cookies.", a: maintenant - 200_000),
            .init(id: "3", role: .utilisateur, texte: "Valide-la et mets en ligne ce soir.", a: maintenant - 60_000),
            .init(id: "4", role: .nova, texte: "C'est noté : je valide la bannière et je programme la mise en ligne à 20 h.\n🔊 Mise en ligne programmée à 20 h.", a: maintenant - 20_000),
        ])
        modele.phase = .pret
        if ProcessInfo.processInfo.arguments.contains("-NovaDemoEcoute") { modele.dictee = .ecoute }
        return modele
    }
}
