import SwiftUI
import WatchConnectivity

@main
struct NovaMontreApp: App {
    @WKApplicationDelegateAdaptor private var delegue: NovaMontreDelegue
    @StateObject private var modele = ProcessInfo.processInfo.arguments.contains("-NovaDemo")
        ? NovaMontreModele.demonstration()
        : NovaMontreModele()

    var body: some Scene {
        WindowGroup {
            ConversationVue()
                .environmentObject(modele)
                .onReceive(NotificationCenter.default.publisher(for: .novaJumelageRecu)) { _ in modele.jumelageRecu() }
        }
    }
}

extension Notification.Name {
    static let novaJumelageRecu = Notification.Name("novaJumelageRecu")
}

/// Receives the watch token once from the iPhone ("Jumeler l'Apple Watch avec Nova") and keeps it
/// in the watch keychain. Afterwards the watch talks to the PC on its own; the iPhone is not a relay.
final class NovaMontreDelegue: NSObject, WKApplicationDelegate, WCSessionDelegate {
    func applicationDidFinishLaunching() {
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        if activationState == .activated { recevoir(session.receivedApplicationContext) }
    }

    func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        recevoir(applicationContext)
    }

    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        recevoir(userInfo)
    }

    private func recevoir(_ contexte: [String: Any]) {
        guard let acces = NovaAcces(contexteMontre: contexte), acces != NovaTrousseau.lire() else { return }
        NovaTrousseau.enregistrer(acces)
        DispatchQueue.main.async { NotificationCenter.default.post(name: .novaJumelageRecu, object: nil) }
    }
}
