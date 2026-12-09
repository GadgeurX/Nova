import CoreLocation
import CoreWLAN
import EventKit
import Foundation

// Nova (Mac) : ce que l'écoute ambiante demande à l'app elle-même, parce que les autorisations
// macOS (localisation pour lire le nom du wifi, agenda) se donnent à une app, pas au binaire
// d'écoute lancé par elle. Compilé dans la même bibliothèque que la dictée (`build.rs`).

private final class Localisation: NSObject, CLLocationManagerDelegate {
    let gestionnaire = CLLocationManager()
    override init() {
        super.init()
        gestionnaire.delegate = self
    }
    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {}
}

private var localisation: Localisation?
private let agenda = EKEventStore()

private func etatLocalisation() -> String {
    let statut = localisation?.gestionnaire.authorizationStatus ?? CLLocationManager().authorizationStatus
    switch statut {
    case .authorizedAlways: return "autorisee"
    case .denied: return "refusee"
    case .restricted: return "restreinte"
    case .notDetermined: return "non_demandee"
    default: return "autorisee"
    }
}

private func etatAgenda() -> String {
    let statut = EKEventStore.authorizationStatus(for: .event)
    if #available(macOS 14.0, *), statut == .fullAccess { return "autorise" }
    switch statut {
    case .authorized: return "autorise"
    case .denied: return "refuse"
    case .restricted: return "restreint"
    case .notDetermined: return "non_demande"
    default: return "partiel"
    }
}

/// À appeler sur le fil principal : demande la localisation et l'agenda seulement s'ils n'ont
/// jamais été demandés (aucune nouvelle fenêtre si Romain a déjà répondu).
@_cdecl("nova_ecoute_demander_autorisations")
public func nova_ecoute_demander_autorisations() {
    if localisation == nil { localisation = Localisation() }
    if localisation!.gestionnaire.authorizationStatus == .notDetermined {
        localisation!.gestionnaire.requestWhenInUseAuthorization()
    }
    if EKEventStore.authorizationStatus(for: .event) == .notDetermined {
        if #available(macOS 14.0, *) {
            agenda.requestFullAccessToEvents { _, _ in }
        } else {
            agenda.requestAccess(to: .event) { _, _ in }
        }
    }
}

private let marqueursVisio = ["zoom.us", "meet.google.com", "teams.microsoft.com", "teams.live.com", "facetime.apple.com", "whereby.com", "webex.com"]

/// Réunion en cours dans l'agenda : avec des participants ou un lien de visio. Son titre, sinon nil.
private func reunionEnCours() -> String? {
    guard etatAgenda() == "autorise" else { return nil }
    let maintenant = Date()
    let predicat = agenda.predicateForEvents(withStart: maintenant.addingTimeInterval(-60), end: maintenant.addingTimeInterval(60), calendars: nil)
    for evenement in agenda.events(matching: predicat) {
        guard !evenement.isAllDay, evenement.startDate <= maintenant, evenement.endDate >= maintenant else { continue }
        if evenement.availability == .free { continue }
        let texte = [evenement.url?.absoluteString, evenement.location, evenement.notes].compactMap { $0 }.joined(separator: " ").lowercased()
        let participants = evenement.attendees?.count ?? 0
        if participants > 0 || marqueursVisio.contains(where: texte.contains) {
            let titre = (evenement.title ?? "réunion").trimmingCharacters(in: .whitespacesAndNewlines)
            return String(titre.prefix(120))
        }
    }
    return nil
}

private let formatISO: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f
}()

/// L'événement d'agenda en cours, quel qu'il soit sauf « journée entière » : titre, début, fin (ISO).
private func agendaEnCours() -> [String: String]? {
    guard etatAgenda() == "autorise" else { return nil }
    let maintenant = Date()
    let predicat = agenda.predicateForEvents(withStart: maintenant.addingTimeInterval(-60), end: maintenant.addingTimeInterval(60), calendars: nil)
    let enCours = agenda.events(matching: predicat)
        .filter { !$0.isAllDay && $0.startDate <= maintenant && $0.endDate >= maintenant }
        .min { $0.startDate > $1.startDate }
    guard let evenement = enCours else { return nil }
    let titre = String((evenement.title ?? "").trimmingCharacters(in: .whitespacesAndNewlines).prefix(120))
    return ["titre": titre, "debut": formatISO.string(from: evenement.startDate), "fin": formatISO.string(from: evenement.endDate)]
}

/// JSON `{ssid, localisation, agenda, reunion, agenda_en_cours}` ; à libérer avec `nova_ecoute_liberer`.
@_cdecl("nova_ecoute_contexte")
public func nova_ecoute_contexte() -> UnsafeMutablePointer<CChar>? {
    let ssid = CWWiFiClient.shared().interface()?.ssid()
    let objet: [String: Any] = [
        "ssid": ssid as Any,
        "localisation": etatLocalisation(),
        "agenda": etatAgenda(),
        "reunion": reunionEnCours() as Any,
        "agenda_en_cours": agendaEnCours() as Any,
    ]
    guard let data = try? JSONSerialization.data(withJSONObject: objet), let texte = String(data: data, encoding: .utf8) else { return nil }
    return strdup(texte)
}

@_cdecl("nova_ecoute_liberer")
public func nova_ecoute_liberer(_ pointeur: UnsafeMutablePointer<CChar>?) {
    free(pointeur)
}
