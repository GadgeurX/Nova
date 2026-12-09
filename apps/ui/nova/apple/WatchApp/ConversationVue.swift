import SwiftUI

/// Home: the Nova conversation. The list button opens the other active sessions.
struct ConversationVue: View {
    @EnvironmentObject private var modele: NovaMontreModele
    @Environment(\.scenePhase) private var scenePhase
    @State private var nouvelleSession = ProcessInfo.processInfo.arguments.contains("-NovaDemoNouvelleSession")
    @State private var sessionsOuvertes = ProcessInfo.processInfo.arguments.contains("-NovaDemoSessions")

    var body: some View {
        NavigationStack {
            Fil(modele: modele, titre: "Nova")
                .toolbar {
                    if modele.phase == .pret {
                        ToolbarItem(placement: .topBarLeading) {
                            Button {
                                sessionsOuvertes = true
                            } label: {
                                Image(systemName: "list.bullet")
                            }
                            .accessibilityLabel("Sessions")
                        }
                        ToolbarItem(placement: .topBarTrailing) {
                            Button {
                                nouvelleSession = true
                            } label: {
                                Image(systemName: "arrow.triangle.2.circlepath")
                            }
                            .accessibilityLabel("Nouvelle session")
                            .disabled(modele.etat == .releve || modele.dictee != .aucune)
                        }
                    }
                }
                .navigationDestination(isPresented: $sessionsOuvertes) {
                    SessionsVue()
                }
                .sheet(isPresented: $nouvelleSession) {
                    NouvelleSessionVue { premier in
                        nouvelleSession = false
                        modele.nouvelleSession(premierMessage: premier)
                    }
                }
                .onOpenURL { url in
                    // Complication tap: straight to dictation.
                    if url.host == "dicter", modele.phase == .pret, modele.dictee == .aucune { modele.basculerDictee() }
                }
        }
        .onChange(of: scenePhase, initial: true) { _, phase in
            // A dimmed screen (inactive) keeps recording; only the background cancels it.
            if phase == .active { modele.suivre() } else { modele.arreter(); if phase == .background { modele.annulerDictee() } }
        }
    }
}

/// The active sessions: title, machine, state. A tap opens the session to read and dictate.
struct SessionsVue: View {
    @StateObject private var liste = NovaSessionsModele(demo: ProcessInfo.processInfo.arguments.contains("-NovaDemo"))

    var body: some View {
        List {
            if let erreur = liste.erreur {
                Text(erreur).font(.footnote).foregroundStyle(.secondary)
            } else if liste.charge && liste.sessions.isEmpty {
                Text("Aucune session active.").font(.footnote).foregroundStyle(.secondary)
            }
            ForEach(liste.sessions) { session in
                NavigationLink {
                    SessionVue(session: session)
                } label: {
                    LigneSession(session: session)
                }
            }
        }
        .navigationTitle("Sessions")
        .overlay { if !liste.charge { ProgressView() } }
        .task { await liste.charger() }
        .refreshable { await liste.charger() }
    }
}

private struct LigneSession: View {
    let session: NovaSessionResume

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(session.titreAffiche)
                .font(.footnote.weight(.semibold))
                .lineLimit(2)
            HStack(spacing: 4) {
                PastilleEtat(etat: session.etat)
                Text(session.etat.libelleSession)
            }
            .font(.caption2)
            if let machine = session.machine {
                Text(machine).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// One session: its last messages and dictation, like the Nova conversation.
private struct SessionVue: View {
    @StateObject private var modele: NovaMontreModele
    @Environment(\.scenePhase) private var scenePhase
    private let titre: String

    init(session: NovaSessionResume) {
        let demo = ProcessInfo.processInfo.arguments.contains("-NovaDemo")
        _modele = StateObject(wrappedValue: demo ? NovaMontreModele.demonstration(session: session.id) : NovaMontreModele(session: session.id))
        titre = session.titreAffiche
    }

    var body: some View {
        Fil(modele: modele, titre: titre)
            .onAppear { modele.suivre() }
            .onDisappear { modele.arreter(); modele.annulerDictee() }
    }
}

/// The conversation of one session: last messages, state, the dictation button.
private struct Fil: View {
    @ObservedObject var modele: NovaMontreModele
    let titre: String

    var body: some View {
        contenu
            .navigationTitle(titre)
            .toolbar {
                if modele.phase == .pret {
                    ToolbarItemGroup(placement: .bottomBar) {
                        // Keyboard and Scribble stay available, second to the voice.
                        TextFieldLink(prompt: Text("Message")) {
                            Image(systemName: "keyboard")
                        } onSubmit: { texte in
                            modele.envoyer(texte)
                        }
                        .accessibilityLabel("Écrire un message")
                        .disabled(modele.etat == .releve || modele.dictee != .aucune)
                        Spacer()
                        BoutonMicro(modele: modele)
                    }
                }
            }
            .fullScreenCover(isPresented: Binding(
                get: { modele.dictee != .aucune },
                set: { ouvert in if !ouvert { modele.annulerDictee() } }
            )) {
                // The close button cancels the recording; the transcription runs to its end.
                Ecoute(modele: modele)
                    .interactiveDismissDisabled(modele.dictee == .transcription)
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
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 8) {
                    ForEach(modele.conversation?.messages.suffix(modele.estNova ? 6 : 3) ?? []) { message in
                        Bulle(modele: modele, message: message)
                    }
                    if let envoye = modele.envoiEnCours {
                        Bulle(modele: modele, message: .init(id: "envoi", role: .utilisateur, texte: envoye, a: Date().timeIntervalSince1970 * 1000))
                            .opacity(0.6)
                    }
                    if let fugace = modele.messageFugace {
                        Text(fugace).font(.caption2).foregroundStyle(.orange).frame(maxWidth: .infinity)
                    }
                    Etat(etat: modele.etat, estNova: modele.estNova)
                }
                .padding(.horizontal, 2)
            }
            .defaultScrollAnchor(.bottom)
        }
    }
}

/// The main button: one tap records, the next one sends.
private struct BoutonMicro: View {
    @ObservedObject var modele: NovaMontreModele

    var body: some View {
        Button {
            modele.basculerDictee()
        } label: {
            Image(systemName: "mic.fill").font(.title3)
        }
        .tint(.purple)
        .accessibilityLabel("Dicter un message")
        .disabled(modele.etat == .releve || modele.dictee == .transcription)
    }
}

/// Full screen while recording or transcribing: tap anywhere on the big button to send.
private struct Ecoute: View {
    @ObservedObject var modele: NovaMontreModele
    @Environment(\.accessibilityReduceMotion) private var reduireMouvement
    @State private var pulse = false

    var body: some View {
        VStack(spacing: 10) {
            if modele.dictee == .ecoute {
                Button {
                    modele.basculerDictee()
                } label: {
                    ZStack {
                        Circle().fill(.red.opacity(0.25)).scaleEffect(pulse ? 1.15 : 0.9)
                        Circle().fill(.red).padding(14)
                        Image(systemName: "arrow.up").font(.title2.weight(.bold)).foregroundStyle(.white)
                    }
                    .frame(width: 84, height: 84)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Envoyer")
                VStack(spacing: 2) {
                    Text("Je vous écoute…").font(.headline)
                    Text("Touchez pour envoyer").font(.caption2).foregroundStyle(.secondary)
                }
                .multilineTextAlignment(.center)
            } else {
                ProgressView()
                Text("Transcription…").font(.footnote).foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(.black)
        .onAppear {
            guard !reduireMouvement else { return }
            withAnimation(.easeInOut(duration: 0.9).repeatForever(autoreverses: true)) { pulse = true }
        }
    }
}

private struct Bulle: View {
    @ObservedObject var modele: NovaMontreModele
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

private struct PastilleEtat: View {
    let etat: NovaConversation.Etat

    var body: some View {
        switch etat {
        case .repond, .releve: Circle().fill(.blue).frame(width: 7, height: 7)
        case .bloquee: Circle().fill(.orange).frame(width: 7, height: 7)
        case .attend: Circle().fill(.green).frame(width: 7, height: 7)
        }
    }
}

private struct Etat: View {
    let etat: NovaConversation.Etat
    let estNova: Bool

    var body: some View {
        HStack(spacing: 6) {
            if etat == .repond || etat == .releve {
                ProgressView().frame(width: 14, height: 14)
            } else {
                PastilleEtat(etat: etat)
            }
            Text(etat == .bloquee ? "Autorisation demandée : ouvrez Nova sur l'iPhone" : (estNova ? etat.libelle : etat.libelleSession))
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

/// "Résumer et repartir" from the watch, with an optional first message (keyboard or Scribble).
struct NouvelleSessionVue: View {
    let demarrer: (String?) -> Void

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                Text("Nouvelle session").font(.headline)
                Text("Nova résume la conversation, garde l'essentiel en mémoire et repart à zéro. Dictez ensuite votre premier message avec le micro.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                Button("Repartir") { demarrer(nil) }
                    .tint(.purple)
                TextFieldLink(prompt: Text("Premier message")) {
                    Label("Écrire un premier message", systemImage: "keyboard")
                } onSubmit: { texte in
                    demarrer(texte)
                }
            }
        }
    }
}
