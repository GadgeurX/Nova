import FluidAudio
import Foundation

/// Un passage de parole détecté par le VAD, prêt pour la diarisation et la transcription.
struct Passage {
    let source: String
    let debut: Date
    let audio: [Float]
    /// Coupé parce que la parole durait trop : la suite arrive dans le passage suivant.
    let coupe: Bool
    var duree: Double { Double(audio.count) / frequence }
    var fin: Date { debut.addingTimeInterval(duree) }
}

/// VAD Silero (FluidAudio) en flux : ne garde en mémoire que la parole en cours et un court
/// pré-roulement. Les silences ne sont jamais transmis à la transcription.
final class Segmenteur {
    private let vad: VadManager
    let source: String
    private var etat: VadStreamState
    private var reste: [Float] = []
    private var tampon: [Float] = []
    private var tamponDebut = 0
    private var total = 0
    private var debutParole: Int?
    private var origine: Date
    private let config: VadSegmentationConfig
    private let preRoulement = Int(0.3 * frequence)
    private let maxPassage = Int(20 * frequence)
    private let bloc = VadManager.chunkSize
    /// Diagnostic (`NOVA_ECOUTE_DIAG=1`) : niveau et probabilité de parole max toutes les 10 s.
    private let diag = ProcessInfo.processInfo.environment["NOVA_ECOUTE_DIAG"] == "1"
    private var diagNiveau: Float = 0
    private var diagProba: Float = 0
    private var diagDepuis = 0

    init(vad: VadManager, source: String, origine: Date = Date()) async {
        self.vad = vad
        self.source = source
        self.origine = origine
        etat = await vad.makeStreamState()
        var c = VadSegmentationConfig.default
        c.minSilenceDuration = 0.7
        c.minSpeechDuration = 0.3
        c.speechPadding = 0.2
        config = c
    }

    var enParole: Bool { debutParole != nil }

    func pousser(_ echantillons: [Float]) async -> [Passage] {
        reste.append(contentsOf: echantillons)
        var sortie: [Passage] = []
        while reste.count >= bloc {
            let morceau = Array(reste.prefix(bloc))
            reste.removeFirst(bloc)
            tampon.append(contentsOf: morceau)
            total += morceau.count
            guard let resultat = try? await vad.processStreamingChunk(morceau, state: etat, config: config, returnSeconds: false) else { continue }
            etat = resultat.state
            if diag {
                diagNiveau = max(diagNiveau, energieRMS(morceau[...]))
                diagProba = max(diagProba, resultat.probability)
                if total - diagDepuis >= Int(10 * frequence) {
                    journal("diag \(source) : rms max \(String(format: "%.4f", diagNiveau)), parole max \(String(format: "%.2f", diagProba)), en parole \(debutParole != nil)")
                    diagNiveau = 0
                    diagProba = 0
                    diagDepuis = total
                }
            }
            if let evenement = resultat.event {
                switch evenement.kind {
                case .speechStart:
                    if debutParole == nil {
                        debutParole = max(tamponDebut, evenement.sampleIndex - preRoulement)
                    }
                case .speechEnd:
                    if let debut = debutParole {
                        let fin = min(total, evenement.sampleIndex + Int(0.4 * frequence))
                        if let p = extraire(debut, fin, coupe: false) { sortie.append(p) }
                        debutParole = nil
                    }
                }
            }
            if let debut = debutParole, total - debut >= maxPassage {
                if let p = extraire(debut, total, coupe: true) { sortie.append(p) }
                debutParole = total
            }
            elaguer()
        }
        return sortie
    }

    /// Fin du flux (mode test, arrêt de l'écoute) : la parole en cours part telle quelle.
    func vider() async -> [Passage] {
        var sortie = await pousser([Float](repeating: 0, count: bloc * 4))
        if let debut = debutParole, let p = extraire(debut, total, coupe: false) {
            sortie.append(p)
        }
        debutParole = nil
        return sortie
    }

    private func extraire(_ debut: Int, _ fin: Int, coupe: Bool) -> Passage? {
        let a = max(0, debut - tamponDebut)
        let b = min(tampon.count, fin - tamponDebut)
        guard b - a >= Int(0.4 * frequence) else { return nil }
        let date = origine.addingTimeInterval(Double(tamponDebut + a) / frequence)
        return Passage(source: source, debut: date, audio: Array(tampon[a..<b]), coupe: coupe)
    }

    /// Hors parole, on ne garde que le pré-roulement ; en parole, ce qui précède le début.
    private func elaguer() {
        let garderDepuis = debutParole ?? max(tamponDebut, total - preRoulement - bloc)
        let aRetirer = garderDepuis - tamponDebut
        if aRetirer > 0 {
            tampon.removeFirst(min(aRetirer, tampon.count))
            tamponDebut += aRetirer
        }
    }
}
