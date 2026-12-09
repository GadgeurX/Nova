import AppIntents
import SwiftUI
import WidgetKit

// Widgets shared by the watch (complication, Smart Stack, control) and the iPhone (lock screen
// widget, control for Control Center, the lock screen and the Action button). They show Nova's state
// and its last 🔊 line as last read on the device (NovaInstantane); they never call the network.

struct NovaEntree: TimelineEntry {
    let date: Date
    let instantane: NovaInstantane?
}

struct NovaFournisseur: TimelineProvider {
    func placeholder(in context: Context) -> NovaEntree {
        NovaEntree(date: Date(), instantane: NovaInstantane(etat: .attend, parole: "Mise en ligne programmée à 20 h.", texte: nil, date: Date()))
    }

    func getSnapshot(in context: Context, completion: @escaping (NovaEntree) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : NovaEntree(date: Date(), instantane: NovaInstantane.dernier()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<NovaEntree>) -> Void) {
        // The device reloads the timeline on each real change (NovaInstantane.enregistrer).
        completion(Timeline(entries: [NovaEntree(date: Date(), instantane: NovaInstantane.dernier())], policy: .never))
    }
}

struct NovaComplication: Widget {
    private var familles: [WidgetFamily] {
        #if os(watchOS)
        [.accessoryCircular, .accessoryCorner, .accessoryRectangular, .accessoryInline]
        #else
        [.accessoryCircular, .accessoryRectangular, .accessoryInline]
        #endif
    }

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "NovaComplication", provider: NovaFournisseur()) { entree in
            NovaComplicationVue(entree: entree)
                .lienDictee()
                .fondDeWidget()
        }
        .configurationDisplayName("Nova")
        .description("État de Nova et sa dernière réponse. Touchez pour dicter.")
        .supportedFamilies(familles)
    }
}

struct NovaComplicationVue: View {
    @Environment(\.widgetFamily) private var famille
    let entree: NovaEntree

    private var etat: NovaConversation.Etat { entree.instantane?.etat ?? .attend }
    private var symbole: String {
        switch etat {
        case .attend: return "sparkle"
        case .repond, .releve: return "ellipsis.bubble.fill"
        case .bloquee: return "exclamationmark.bubble.fill"
        }
    }

    var body: some View {
        switch famille {
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Label(etat.libelle, systemImage: symbole)
                    .font(.headline)
                    .widgetAccentable()
                Text(entree.instantane?.parole ?? entree.instantane?.texte ?? "Touchez pour parler à Nova")
                    .font(.caption)
                    .lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        case .accessoryInline:
            Label(entree.instantane?.parole ?? etat.libelle, systemImage: symbole)
        #if os(watchOS)
        case .accessoryCorner:
            Image(systemName: symbole)
                .font(.title3)
                .widgetLabel(etat.libelle)
                .widgetAccentable()
        #endif
        default:
            ZStack {
                AccessoryWidgetBackground()
                Image(systemName: symbole).font(.title3).widgetAccentable()
            }
            .accessibilityLabel(etat.libelle)
        }
    }
}

private extension View {
    /// Watch: a tap on the complication opens Nova straight into dictation.
    @ViewBuilder func lienDictee() -> some View {
        #if os(watchOS)
        widgetURL(URL(string: "nova-montre://dicter"))
        #else
        self
        #endif
    }

    @ViewBuilder func fondDeWidget() -> some View {
        if #available(iOS 17.0, watchOS 10.0, *) {
            containerBackground(.fill.tertiary, for: .widget)
        } else {
            self
        }
    }
}

/// Control (iOS 18, watchOS 26): Control Center, lock screen, Action button (iPhone and Apple Watch
/// Ultra). It opens Nova; "Demander à Nova" with dictation is the Siri shortcut of the same name.
@available(iOS 18.0, watchOS 26.0, *)
struct NovaControle: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "NovaControle") {
            ControlWidgetButton(action: OuvrirNovaIntent()) {
                Label("Nova", systemImage: "sparkle")
            }
        }
        .displayName("Ouvrir Nova")
        .description("Ouvre la conversation Nova.")
    }
}
