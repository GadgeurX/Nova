import AppIntents

/// Siri phrases on the watch. On an Apple Watch Ultra, the Action button runs one of them
/// (Réglages > Bouton Action > Raccourci > « Demander à Nova »).
struct NovaMontreRaccourcis: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: DemanderANovaIntent(),
            phrases: ["Demander à \(.applicationName)", "Parler à \(.applicationName)", "Message pour \(.applicationName)"],
            shortTitle: "Demander à Nova",
            systemImageName: "mic.fill"
        )
        AppShortcut(
            intent: NouvelleSessionNovaIntent(),
            phrases: ["Nouvelle session \(.applicationName)", "Nouvelle session avec \(.applicationName)"],
            shortTitle: "Nouvelle session",
            systemImageName: "arrow.triangle.2.circlepath"
        )
    }
}
