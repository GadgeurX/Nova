import AppIntents
import Foundation

// Intents shared by the iPhone app and the watch app: Siri, the Shortcuts app, the Action button
// (iPhone, and Apple Watch Ultra through a shortcut), Spotlight. Both talk to Nova directly with the
// device token (NovaDistantClient).

/// "Demander à Nova": Siri asks for the message (dictation), sends it to the Nova conversation and
/// says the short reply (its 🔊 line) when it comes within 25 s.
struct DemanderANovaIntent: AppIntent {
    static let title: LocalizedStringResource = "Demander à Nova"
    static let description = IntentDescription("Envoie un message à la conversation Nova et donne sa réponse courte.")

    @Parameter(title: "Message", requestValueDialog: IntentDialog("Que voulez-vous demander à Nova ?"))
    var message: String

    static var parameterSummary: some ParameterSummary {
        Summary("Demander \(\.$message) à Nova")
    }

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let client = NovaDistantClient(acces: NovaTrousseau.lire)
        let phrase: String
        do {
            try await client.envoyer(texte: message)
            let conversation = try await client.attendreFinDuTour(delai: 25)
            NovaInstantane.publier(conversation.instantane)
            phrase = Self.phrase(pour: conversation)
        } catch let erreur as NovaDistantErreur {
            phrase = erreur.phrase
        }
        return .result(value: phrase, dialog: IntentDialog(stringLiteral: phrase))
    }

    static func phrase(pour conversation: NovaConversation) -> String {
        if let reponse = conversation.reponseAuDernierMessage, conversation.etat != .repond {
            return reponse.parole ?? reponse.court(maximum: 200)
        }
        switch conversation.etat {
        case .bloquee: return "Nova attend une autorisation. Ouvrez Nova sur l'iPhone."
        default: return "Message envoyé. Nova répond encore, la suite sera dans l'app."
        }
    }
}

/// "Nouvelle session Nova": the PC summarizes the conversation, keeps the essentials in memory and
/// starts a fresh coordinator session, then sends the first message when one is dictated.
struct NouvelleSessionNovaIntent: AppIntent {
    static let title: LocalizedStringResource = "Nouvelle session Nova"
    static let description = IntentDescription("Résume la conversation Nova et repart sur une nouvelle session.")

    @Parameter(title: "Premier message", requestValueDialog: IntentDialog("Par quoi commencer la nouvelle session ?"))
    var premierMessage: String?

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let client = NovaDistantClient(acces: NovaTrousseau.lire)
        do {
            try await client.nouvelleSession(premierMessage: premierMessage)
            return .result(dialog: "C'est parti. Nova résume la conversation et repart, comptez une minute.")
        } catch let erreur as NovaDistantErreur {
            return .result(dialog: IntentDialog(stringLiteral: erreur.phrase))
        }
    }
}

/// Opens Nova (complications, controls, widgets).
struct OuvrirNovaIntent: AppIntent {
    static let title: LocalizedStringResource = "Ouvrir Nova"
    static let openAppWhenRun = true

    func perform() async throws -> some IntentResult {
        .result()
    }
}
