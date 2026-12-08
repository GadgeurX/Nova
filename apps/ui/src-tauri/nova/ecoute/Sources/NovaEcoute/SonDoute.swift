import AVFoundation
import Foundation

/// Le petit son du doute : une seule note douce et brève (sol 5, 180 ms, attaque et extinction
/// progressives, volume bas), fabriquée en mémoire. Jamais une voix.
final class SonDoute {
    private var lecteur: AVAudioPlayer?
    private lazy var donnees: Data = SonDoute.fabriquer()

    func jouer() {
        do {
            let lecteur = try AVAudioPlayer(data: donnees)
            lecteur.volume = 0.35
            lecteur.play()
            self.lecteur = lecteur
        } catch {
            journal("son du doute impossible : \(error.localizedDescription)")
        }
    }

    private static func fabriquer() -> Data {
        let frequenceEch = 44_100
        let duree = 0.18
        let note = 784.0
        let n = Int(Double(frequenceEch) * duree)
        var echantillons = [Int16](repeating: 0, count: n)
        for i in 0..<n {
            let t = Double(i) / Double(frequenceEch)
            // Enveloppe : montée de 15 ms, puis extinction exponentielle.
            let enveloppe = min(1, t / 0.015) * exp(-t * 14)
            let valeur = sin(2 * .pi * note * t) * enveloppe * 0.5
            echantillons[i] = Int16(max(-1, min(1, valeur)) * Double(Int16.max))
        }
        var wav = Data()
        func ajouter<T>(_ v: T) { withUnsafeBytes(of: v) { wav.append(contentsOf: $0) } }
        let octets = UInt32(n * 2)
        wav.append(contentsOf: Array("RIFF".utf8)); ajouter(UInt32(36 + octets).littleEndian)
        wav.append(contentsOf: Array("WAVEfmt ".utf8)); ajouter(UInt32(16).littleEndian)
        ajouter(UInt16(1).littleEndian); ajouter(UInt16(1).littleEndian)
        ajouter(UInt32(frequenceEch).littleEndian); ajouter(UInt32(frequenceEch * 2).littleEndian)
        ajouter(UInt16(2).littleEndian); ajouter(UInt16(16).littleEndian)
        wav.append(contentsOf: Array("data".utf8)); ajouter(octets.littleEndian)
        for e in echantillons { ajouter(e.littleEndian) }
        return wav
    }
}
