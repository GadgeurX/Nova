import AppKit
import CoreAudio
import Foundation

/// Processus qui utilisent l'audio en ce moment (Core Audio, macOS 14.2+) : sert à repérer une
/// appli d'appel qui tient le micro, et une appli de vidéo ou de musique qui joue sur le Mac.
struct ProcessusAudio {
    let objet: AudioObjectID
    let pid: pid_t
    let bundle: String
    let entree: Bool
    let sortie: Bool
}

private func lire<T>(_ objet: AudioObjectID, _ selecteur: AudioObjectPropertySelector, _ defaut: T) -> T {
    var adresse = AudioObjectPropertyAddress(mSelector: selecteur, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var taille = UInt32(MemoryLayout<T>.size)
    var valeur = defaut
    let statut = withUnsafeMutablePointer(to: &valeur) { AudioObjectGetPropertyData(objet, &adresse, 0, nil, &taille, $0) }
    return statut == noErr ? valeur : defaut
}

func listerProcessusAudio() -> [ProcessusAudio] {
    var adresse = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyProcessObjectList, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var taille: UInt32 = 0
    guard AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &adresse, 0, nil, &taille) == noErr, taille > 0 else { return [] }
    var objets = [AudioObjectID](repeating: 0, count: Int(taille) / MemoryLayout<AudioObjectID>.size)
    guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &adresse, 0, nil, &taille, &objets) == noErr else { return [] }
    return objets.map { objet in
        let bundle: CFString = lire(objet, kAudioProcessPropertyBundleID, "" as CFString)
        return ProcessusAudio(
            objet: objet,
            pid: lire(objet, kAudioProcessPropertyPID, pid_t(-1)),
            bundle: bundle as String,
            entree: lire(objet, kAudioProcessPropertyIsRunningInput, UInt32(0)) != 0,
            sortie: lire(objet, kAudioProcessPropertyIsRunningOutput, UInt32(0)) != 0
        )
    }
}

/// Applis d'appel connues, par préfixe d'identifiant (les navigateurs couvrent Meet).
private let applisAppel: [(prefixe: String, nom: String)] = [
    ("com.microsoft.teams", "teams"),
    ("us.zoom.", "zoom"),
    ("com.apple.FaceTime", "facetime"),
    ("com.apple.avconferenced", "facetime"),
    ("net.whatsapp.", "whatsapp"),
    ("desktop.WhatsApp", "whatsapp"),
    ("com.hnc.Discord", "discord"),
    ("com.tinyspeck.slackmacgap", "slack"),
    ("com.google.Chrome", "navigateur"),
    ("com.brave.Browser", "navigateur"),
    ("company.thebrowser.", "navigateur"),
    ("com.microsoft.edgemac", "navigateur"),
    ("org.mozilla.firefox", "navigateur"),
    ("com.vivaldi.", "navigateur"),
]

private let applisMedia: [(prefixe: String, nom: String)] = [
    ("com.apple.Music", "musique"),
    ("com.spotify.client", "spotify"),
    ("com.apple.TV", "tv"),
    ("com.apple.podcasts", "podcasts"),
    ("org.videolan.vlc", "vlc"),
    ("com.colliderli.iina", "iina"),
    ("com.netflix.", "netflix"),
    ("com.deezer.", "deezer"),
]

private func nom(_ bundle: String, dans liste: [(prefixe: String, nom: String)]) -> String? {
    liste.first { bundle.hasPrefix($0.prefixe) }?.nom
}

struct EtatAppel: Equatable {
    let appli: String
    /// Les processus de l'appli qui jouent du son : la cible du tap.
    let objetsSortie: [AudioObjectID]
}

/// Un appel est en cours quand une appli d'appel tient le micro. Le processus d'écoute lui-même et
/// la vue web de Nova (processus WebKit, impossible à distinguer de Safari) sont exclus.
func appelEnCours(_ processus: [ProcessusAudio]) -> EtatAppel? {
    let moi = ProcessInfo.processInfo.processIdentifier
    let parent = getppid()
    let candidats = processus.filter { $0.pid != moi && $0.pid != parent && !$0.bundle.hasPrefix("com.apple.WebKit") }
    guard let appli = candidats.first(where: { $0.entree && nom($0.bundle, dans: applisAppel) != nil }).flatMap({ nom($0.bundle, dans: applisAppel) }) else {
        return nil
    }
    let objets = candidats.filter { nom($0.bundle, dans: applisAppel) == appli && $0.sortie }.map(\.objet)
    return EtatAppel(appli: appli, objetsSortie: objets)
}

/// Une appli de vidéo ou de musique joue du son sur le Mac.
func mediaEnLecture(_ processus: [ProcessusAudio]) -> String? {
    processus.first { $0.sortie && nom($0.bundle, dans: applisMedia) != nil }.flatMap { nom($0.bundle, dans: applisMedia) }
}

/// Nom affichable d'une appli (« Microsoft Teams »), nil si le processus est parti.
func nomAppli(_ pid: pid_t) -> String? {
    NSRunningApplication(processIdentifier: pid)?.localizedName
}
