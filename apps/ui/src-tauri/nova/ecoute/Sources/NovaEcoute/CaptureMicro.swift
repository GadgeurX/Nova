import AVFoundation
import CoreAudio
import Foundation

/// Micro du Mac en continu (AVAudioEngine), converti en 16 kHz mono, jamais écrit sur disque.
/// Le micro intégré est préféré : ouvrir le micro d'AirPods en continu les ferait passer en
/// mode appel. Pendant un appel, le traitement vocal (annulation d'écho) retire la voix des
/// interlocuteurs qui sortirait des haut-parleurs.
final class CaptureMicro {
    private var moteur: AVAudioEngine?
    private let reech = Reechantillonneur()
    private let recevoir: ([Float]) -> Void
    private(set) var traitementVocal = false
    private var observateur: NSObjectProtocol?
    private(set) var nomAppareil = "?"
    private var relancePrevue = false

    init(recevoir: @escaping ([Float]) -> Void) {
        self.recevoir = recevoir
    }

    var actif: Bool { moteur?.isRunning == true }

    func demarrer(traitementVocal: Bool) throws {
        arreter()
        let moteur = AVAudioEngine()
        let entree = moteur.inputNode
        if traitementVocal {
            try entree.setVoiceProcessingEnabled(true)
            entree.voiceProcessingOtherAudioDuckingConfiguration = .init(enableAdvancedDucking: false, duckingLevel: .min)
        } else if let integre = CaptureMicro.microIntegre(), integre != CaptureMicro.entreeParDefaut(), let unite = entree.audioUnit {
            var id = integre
            AudioUnitSetProperty(unite, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &id, UInt32(MemoryLayout<AudioDeviceID>.size))
        }
        let format = entree.outputFormat(forBus: 0)
        guard format.sampleRate > 0 else { throw NSError(domain: "CaptureMicro", code: 1, userInfo: [NSLocalizedDescriptionKey: "aucune entrée micro"]) }
        let reech = self.reech
        let recevoir = self.recevoir
        entree.installTap(onBus: 0, bufferSize: 4096, format: format) { tampon, _ in
            let echantillons = reech.convertir(tampon)
            if !echantillons.isEmpty { recevoir(echantillons) }
        }
        moteur.prepare()
        try moteur.start()
        self.moteur = moteur
        self.traitementVocal = traitementVocal
        nomAppareil = traitementVocal ? "micro par défaut, traitement vocal" : (CaptureMicro.microIntegre() != nil ? "micro intégré" : "micro par défaut")
        // Changement d'appareil (casque branché, AirPods) : le moteur s'arrête de lui-même. On le
        // relance une fois, un peu plus tard, seulement s'il est vraiment arrêté (choisir le micro
        // ci-dessus produit aussi cette notification, moteur en marche).
        observateur = NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: moteur, queue: nil) { [weak self] _ in
            guard let self, !self.relancePrevue else { return }
            self.relancePrevue = true
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in
                guard let self else { return }
                self.relancePrevue = false
                guard self.moteur != nil, self.moteur?.isRunning == false else { return }
                journal("micro : appareil changé, redémarrage")
                do { try self.demarrer(traitementVocal: self.traitementVocal) } catch { journal("micro : redémarrage impossible : \(error.localizedDescription)") }
            }
        }
    }

    func arreter() {
        if let observateur { NotificationCenter.default.removeObserver(observateur) }
        observateur = nil
        moteur?.inputNode.removeTap(onBus: 0)
        moteur?.stop()
        moteur = nil
    }

    static func entreeParDefaut() -> AudioDeviceID? {
        var adresse = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultInputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var appareil = AudioDeviceID(kAudioObjectUnknown)
        var taille = UInt32(MemoryLayout<AudioDeviceID>.size)
        guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &adresse, 0, nil, &taille, &appareil) == noErr else { return nil }
        return appareil
    }

    /// Le micro intégré du Mac, s'il existe.
    static func microIntegre() -> AudioDeviceID? {
        var adresse = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDevices, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var taille: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &adresse, 0, nil, &taille) == noErr else { return nil }
        var appareils = [AudioDeviceID](repeating: 0, count: Int(taille) / MemoryLayout<AudioDeviceID>.size)
        guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &adresse, 0, nil, &taille, &appareils) == noErr else { return nil }
        for appareil in appareils {
            var transport: UInt32 = 0
            var t = UInt32(MemoryLayout<UInt32>.size)
            var a = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyTransportType, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
            guard AudioObjectGetPropertyData(appareil, &a, 0, nil, &t, &transport) == noErr, transport == kAudioDeviceTransportTypeBuiltIn else { continue }
            var flux = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyStreams, mScope: kAudioObjectPropertyScopeInput, mElement: kAudioObjectPropertyElementMain)
            var tailleFlux: UInt32 = 0
            if AudioObjectGetPropertyDataSize(appareil, &flux, 0, nil, &tailleFlux) == noErr, tailleFlux > 0 {
                return appareil
            }
        }
        return nil
    }
}
