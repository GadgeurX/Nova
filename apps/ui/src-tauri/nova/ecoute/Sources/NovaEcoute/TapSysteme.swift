import AVFoundation
import CoreAudio
import Foundation

/// Audio système d'un appel : un Core Audio process tap (macOS 14.2+) sur les processus de
/// l'appli d'appel, lu par un agrégat privé. Pas d'enregistrement d'écran, rien sur disque.
final class TapSysteme {
    private var tap = AudioObjectID(kAudioObjectUnknown)
    private var agregat = AudioObjectID(kAudioObjectUnknown)
    private var proc: AudioDeviceIOProcID?
    private let file = DispatchQueue(label: "nova.ecoute.tap", qos: .userInitiated)
    private let reech = Reechantillonneur()
    let objets: [AudioObjectID]

    init(objets: [AudioObjectID], recevoir: @escaping ([Float]) -> Void) throws {
        self.objets = objets
        let description = CATapDescription(stereoMixdownOfProcesses: objets)
        description.uuid = UUID()
        description.muteBehavior = .unmuted
        description.isPrivate = true
        description.name = "Nova écoute"
        var statut = AudioHardwareCreateProcessTap(description, &tap)
        guard statut == noErr else { throw TapSysteme.erreur("création du tap", statut) }

        let sortie = try TapSysteme.uidSortieParDefaut()
        let configuration: [String: Any] = [
            kAudioAggregateDeviceNameKey: "Nova écoute",
            kAudioAggregateDeviceUIDKey: UUID().uuidString,
            kAudioAggregateDeviceMainSubDeviceKey: sortie,
            kAudioAggregateDeviceIsPrivateKey: true,
            kAudioAggregateDeviceIsStackedKey: false,
            kAudioAggregateDeviceTapAutoStartKey: true,
            kAudioAggregateDeviceSubDeviceListKey: [[kAudioSubDeviceUIDKey: sortie]],
            kAudioAggregateDeviceTapListKey: [[kAudioSubTapDriftCompensationKey: true, kAudioSubTapUIDKey: description.uuid.uuidString]],
        ]
        statut = AudioHardwareCreateAggregateDevice(configuration as CFDictionary, &agregat)
        guard statut == noErr else {
            fermer()
            throw TapSysteme.erreur("création de l'agrégat", statut)
        }

        var adresse = AudioObjectPropertyAddress(mSelector: kAudioTapPropertyFormat, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var asbd = AudioStreamBasicDescription()
        var taille = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
        statut = AudioObjectGetPropertyData(tap, &adresse, 0, nil, &taille, &asbd)
        guard statut == noErr, let format = AVAudioFormat(streamDescription: &asbd) else {
            fermer()
            throw TapSysteme.erreur("format du tap", statut)
        }
        let reech = self.reech
        statut = AudioDeviceCreateIOProcIDWithBlock(&proc, agregat, file) { _, entree, _, _, _ in
            guard let tampon = AVAudioPCMBuffer(pcmFormat: format, bufferListNoCopy: entree, deallocator: nil) else { return }
            let echantillons = reech.convertir(tampon)
            if !echantillons.isEmpty { recevoir(echantillons) }
        }
        guard statut == noErr, let proc else {
            fermer()
            throw TapSysteme.erreur("lecture de l'agrégat", statut)
        }
        statut = AudioDeviceStart(agregat, proc)
        guard statut == noErr else {
            fermer()
            throw TapSysteme.erreur("démarrage", statut)
        }
    }

    func fermer() {
        if agregat != kAudioObjectUnknown, let proc {
            AudioDeviceStop(agregat, proc)
            AudioDeviceDestroyIOProcID(agregat, proc)
        }
        proc = nil
        if agregat != kAudioObjectUnknown { AudioHardwareDestroyAggregateDevice(agregat) }
        agregat = AudioObjectID(kAudioObjectUnknown)
        if tap != kAudioObjectUnknown { AudioHardwareDestroyProcessTap(tap) }
        tap = AudioObjectID(kAudioObjectUnknown)
    }

    deinit { fermer() }

    private static func uidSortieParDefaut() throws -> String {
        var adresse = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultSystemOutputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var appareil = AudioDeviceID(kAudioObjectUnknown)
        var taille = UInt32(MemoryLayout<AudioDeviceID>.size)
        var statut = AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &adresse, 0, nil, &taille, &appareil)
        guard statut == noErr else { throw erreur("sortie par défaut", statut) }
        adresse.mSelector = kAudioDevicePropertyDeviceUID
        var uid: CFString = "" as CFString
        taille = UInt32(MemoryLayout<CFString>.size)
        statut = withUnsafeMutablePointer(to: &uid) { AudioObjectGetPropertyData(appareil, &adresse, 0, nil, &taille, $0) }
        guard statut == noErr else { throw erreur("identifiant de la sortie", statut) }
        return uid as String
    }

    private static func erreur(_ etape: String, _ statut: OSStatus) -> NSError {
        NSError(domain: "TapSysteme", code: Int(statut), userInfo: [NSLocalizedDescriptionKey: "tap audio système : \(etape) (\(statut))"])
    }
}
