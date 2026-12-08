import AppIntents
import Foundation
import WatchConnectivity

/// "Jumeler l'Apple Watch avec Nova" (iPhone, Tailscale on): asks the PC for one token for this
/// iPhone and one for the watch (each replacing the previous one of the same device), keeps the
/// iPhone's in its keychain and hands the watch's over once through WatchConnectivity. The iPhone is
/// not a relay: afterwards the watch talks to the PC by itself.
struct JumelerMontreNovaIntent: AppIntent {
    static let title: LocalizedStringResource = "Jumeler l'Apple Watch avec Nova"
    static let description = IntentDescription("Crée sur le PC un accès pour cet iPhone et pour la montre, puis l'envoie à la montre. Tailscale doit être actif.")

    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard let gestion = NovaJumelage.urlGestion() else {
            return .result(dialog: "Adresse du PC introuvable dans l'app.")
        }
        do {
            let iphone = try await NovaJumelage.creerAppareil(nom: "iPhone", gestion: gestion)
            NovaTrousseau.enregistrer(iphone)

            let lien = NovaLienMontre.partage
            guard await lien.activer(), WCSession.default.isPaired, WCSession.default.isWatchAppInstalled else {
                return .result(dialog: "iPhone jumelé. Installez Nova sur la montre, puis relancez ce raccourci.")
            }
            let montre = try await NovaJumelage.creerAppareil(nom: "Apple Watch", gestion: gestion)
            // Delivered once (not kept like an application context), even if the watch app is closed.
            WCSession.default.transferUserInfo(montre.contexteMontre)
            return .result(dialog: "iPhone et montre jumelés. Ouvrez Nova sur la montre.")
        } catch {
            return .result(dialog: "Le PC n'a pas répondu. Tailscale est-il actif sur l'iPhone ?")
        }
    }
}

enum NovaJumelage {
    /// `https://<pc>/aiguillage/v1/distant/appareils`, from `NovaAiguillageURL` (Info.plist, set at build).
    static func urlGestion(bundle: Bundle = .main) -> URL? {
        guard let base = bundle.object(forInfoDictionaryKey: "NovaAiguillageURL") as? String,
              let url = URL(string: base), url.scheme == "https"
        else { return nil }
        return url.appendingPathComponent("distant/appareils")
    }

    static func creerAppareil(nom: String, gestion: URL) async throws -> NovaAcces {
        var requete = URLRequest(url: gestion, timeoutInterval: 20)
        requete.httpMethod = "POST"
        requete.setValue("application/json", forHTTPHeaderField: "Content-Type")
        requete.httpBody = try JSONSerialization.data(withJSONObject: ["nom": nom, "remplace": true])
        let (data, reponse) = try await URLSession.shared.data(for: requete)
        guard (reponse as? HTTPURLResponse)?.statusCode == 201 || (reponse as? HTTPURLResponse)?.statusCode == 200 else {
            throw NovaDistantErreur.serveur(statut: (reponse as? HTTPURLResponse)?.statusCode ?? 0, message: nil)
        }
        return try NovaAcces.depuisReponseJumelage(data)
    }
}

/// WatchConnectivity on the iPhone, only for the one-time token handoff.
final class NovaLienMontre: NSObject, WCSessionDelegate {
    static let partage = NovaLienMontre()
    private var attentes: [CheckedContinuation<Bool, Never>] = []
    private let verrou = NSLock()

    func activer() async -> Bool {
        guard WCSession.isSupported() else { return false }
        let session = WCSession.default
        if session.activationState == .activated { return true }
        return await withCheckedContinuation { suite in
            verrou.withLock { attentes.append(suite) }
            session.delegate = self
            session.activate()
        }
    }

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        let enAttente = verrou.withLock { () -> [CheckedContinuation<Bool, Never>] in
            defer { attentes.removeAll() }
            return attentes
        }
        enAttente.forEach { $0.resume(returning: activationState == .activated) }
    }

    func sessionDidBecomeInactive(_ session: WCSession) {}

    func sessionDidDeactivate(_ session: WCSession) {
        session.activate()
    }
}
