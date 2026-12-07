import AVFoundation
import Foundation
import SoundAnalysis

/// Classifieur de sons intégré à macOS (SoundAnalysis), sur l'audio d'un tour, en mémoire.
final class Sons {
    struct Resultat {
        var scores: [String: Double] = [:]
        var musique: Double { max(scores["music"] ?? 0, scores["singing"] ?? 0) }
        var rires: Double { ["laughter", "belly_laugh", "giggle", "chuckle_chortle", "snicker", "baby_laughter"].map { scores[$0] ?? 0 }.max() ?? 0 }
        var applaudissements: Double { max(scores["applause"] ?? 0, max(scores["cheering"] ?? 0, scores["clapping"] ?? 0)) }
        var foule: Double { max(scores["crowd"] ?? 0, max(scores["babble"] ?? 0, scores["chatter"] ?? 0)) }
        /// Sons nets hors parole, pour les étiquettes `son:...`.
        var marquants: [String] {
            scores.filter { $0.value >= 0.6 && !["speech", "silence"].contains($0.key) }
                .sorted { $0.value > $1.value }.prefix(5).map(\.key)
        }
    }

    private final class Observateur: NSObject, SNResultsObserving {
        var scores: [String: Double] = [:]
        func request(_ request: SNRequest, didProduce result: SNResult) {
            guard let classement = result as? SNClassificationResult else { return }
            for c in classement.classifications where c.confidence > 0.05 {
                scores[c.identifier] = max(scores[c.identifier] ?? 0, c.confidence)
            }
        }
    }

    private let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: frequence, channels: 1, interleaved: false)!

    func analyser(_ audio: ArraySlice<Float>) -> Resultat {
        guard audio.count >= Int(frequence), let tampon = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(audio.count)) else {
            return Resultat()
        }
        tampon.frameLength = AVAudioFrameCount(audio.count)
        audio.withUnsafeBufferPointer { source in
            tampon.floatChannelData![0].update(from: source.baseAddress!, count: audio.count)
        }
        let analyseur = SNAudioStreamAnalyzer(format: format)
        let observateur = Observateur()
        do {
            let requete = try SNClassifySoundRequest(classifierIdentifier: .version1)
            if case .durationRange(let plage) = requete.windowDurationConstraint {
                let duree = CMTime(seconds: 1.5, preferredTimescale: 16_000)
                if plage.containsTime(duree) { requete.windowDuration = duree }
            }
            try analyseur.add(requete, withObserver: observateur)
            analyseur.analyze(tampon, atAudioFramePosition: 0)
            analyseur.completeAnalysis()
        } catch {
            return Resultat()
        }
        return Resultat(scores: observateur.scores)
    }
}
