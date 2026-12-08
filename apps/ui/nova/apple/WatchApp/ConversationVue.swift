import SwiftUI

/// The single watch screen: the Nova conversation (last messages, short), its state, and dictation.
struct ConversationVue: View {
    @EnvironmentObject private var modele: NovaMontreModele
    @Environment(\.scenePhase) private var scenePhase
    @State private var nouvelleSession = ProcessInfo.processInfo.arguments.contains("-NovaDemoNouvelleSession")

    var body: some View {
        NavigationStack {
            contenu
                .navigationTitle("Nova")
                .toolbar {
                    if modele.phase == .pret {
                        ToolbarItem(placement: .topBarTrailing) {
                            Button {
                                nouvelleSession = true
                            } label: {
                                Image(systemName: "arrow.triangle.2.circlepath")
                            }
                            .accessibilityLabel("Nouvelle session")
                            .disabled(modele.etat == .releve)
                        }
                        ToolbarItemGroup(placement: .bottomBar) {
                            Spacer()
                            TextFieldLink(prompt: Text("Message pour Nova")) {
                                Image(systemName: "mic.fill")
                                    .font(.title3)
                            } onSubmit: { texte in
                                modele.envoyer(texte)
                            }
                            .accessibilityLabel("Dicter un message")
                            .disabled(modele.etat == .releve)
                            .tint(.purple)
                        }
                    }
                }
                .sheet(isPresented: $nouvelleSession) {
                    NouvelleSessionVue { premier in
                        nouvelleSession = false
                        modele.nouvelleSession(premierMessage: premier)
                    }
                }
        }
        .onChange(of: scenePhase, initial: true) { _, phase in
            if phase == .active { modele.suivre() } else { modele.arreter() }
        }
    }

    @ViewBuilder private var contenu: some View {
        switch modele.phase {
        case .chargement:
            ProgressView()
        case .nonJumele:
            Explication(
                icone: "iphone.and.arrow.forward",
                titre: "À jumeler",
                texte: "Sur l'iPhone, ouvrez Raccourcis et lancez « Jumeler l'Apple Watch avec Nova »."
            )
        case .erreur(let phrase):
            VStack(spacing: 8) {
                Explication(icone: "wifi.exclamationmark", titre: "Nova injoignable", texte: phrase)
                Button("Réessayer") { modele.suivre() }
            }
        case .pret:
            Fil()
        }
    }
}

private struct Fil: View {
    @EnvironmentObject private var modele: NovaMontreModele

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 8) {
                ForEach(modele.conversation?.messages.suffix(6) ?? []) { message in
                    Bulle(message: message)
                }
                if let envoye = modele.envoiEnCours {
                    Bulle(message: .init(id: "envoi", role: .utilisateur, texte: envoye, a: Date().timeIntervalSince1970 * 1000))
                        .opacity(0.6)
                }
                Etat(etat: modele.etat)
                    .id("bas")
            }
            .padding(.horizontal, 2)
        }
        .defaultScrollAnchor(.bottom)
    }
}

private struct Bulle: View {
    @EnvironmentObject private var modele: NovaMontreModele
    let message: NovaConversation.Message

    var body: some View {
        if message.role == .utilisateur {
            Text(message.texte)
                .font(.footnote)
                .lineLimit(4)
                .padding(8)
                .background(.purple.opacity(0.35), in: RoundedRectangle(cornerRadius: 12))
                .frame(maxWidth: .infinity, alignment: .trailing)
        } else {
            let lu = message.lu
            VStack(alignment: .leading, spacing: 4) {
                if let parole = lu.parole {
                    Button {
                        modele.lireAVoixHaute(parole)
                    } label: {
                        Label(parole, systemImage: "speaker.wave.2.fill")
                            .font(.footnote.weight(.semibold))
                            .multilineTextAlignment(.leading)
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Lire à voix haute")
                }
                if !lu.texte.isEmpty, lu.texte != lu.parole {
                    Text(lu.court(maximum: 280))
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
            }
            .padding(8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(.gray.opacity(0.2), in: RoundedRectangle(cornerRadius: 12))
        }
    }
}

private struct Etat: View {
    let etat: NovaConversation.Etat

    var body: some View {
        HStack(spacing: 6) {
            if etat == .repond || etat == .releve {
                ProgressView().frame(width: 14, height: 14)
            } else {
                Circle().fill(etat == .bloquee ? .orange : .green).frame(width: 8, height: 8)
            }
            Text(etat == .bloquee ? "Autorisation demandée : ouvrez Nova sur l'iPhone" : etat.libelle)
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 4)
    }
}

private struct Explication: View {
    let icone: String
    let titre: String
    let texte: String

    var body: some View {
        ScrollView {
            VStack(spacing: 6) {
                Image(systemName: icone).font(.title2).foregroundStyle(.purple)
                Text(titre).font(.headline)
                Text(texte).font(.footnote).multilineTextAlignment(.center).foregroundStyle(.secondary)
            }
        }
    }
}

/// "Résumer et repartir" from the watch, with an optional dictated first message.
struct NouvelleSessionVue: View {
    let demarrer: (String?) -> Void

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                Text("Nouvelle session").font(.headline)
                Text("Nova résume la conversation, garde l'essentiel en mémoire et repart à zéro.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                TextFieldLink(prompt: Text("Premier message")) {
                    Label("Dicter le premier message", systemImage: "mic.fill")
                } onSubmit: { texte in
                    demarrer(texte)
                }
                .tint(.purple)
                Button("Sans message") { demarrer(nil) }
            }
        }
    }
}
