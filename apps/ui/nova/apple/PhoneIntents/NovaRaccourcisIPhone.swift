import AppIntents

/// Siri phrases and Shortcuts actions of the iPhone app. The Action button and the lock screen use
/// them through a shortcut or the Nova control (NovaControle).
struct NovaRaccourcisIPhone: AppShortcutsProvider {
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
        AppShortcut(
            intent: JumelerMontreNovaIntent(),
            phrases: ["Jumeler la montre avec \(.applicationName)"],
            shortTitle: "Jumeler la montre",
            systemImageName: "applewatch"
        )
    }
}
