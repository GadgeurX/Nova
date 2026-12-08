import AVFoundation
import Foundation

let frequence = 16_000.0

/// Convertit un flux audio quelconque en mono float32 16 kHz, en gardant l'état du rééchantillonneur
/// d'un tampon à l'autre (pas de clic aux jointures). Tout reste en mémoire.
final class Reechantillonneur {
    private let sortie = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: frequence, channels: 1, interleaved: false)!
    private var convertisseur: AVAudioConverter?
    private var formatEntree: AVAudioFormat?

    func convertir(_ tampon: AVAudioPCMBuffer) -> [Float] {
        if formatEntree != tampon.format || convertisseur == nil {
            formatEntree = tampon.format
            convertisseur = AVAudioConverter(from: tampon.format, to: sortie)
        }
        guard let convertisseur else { return [] }
        let capacite = AVAudioFrameCount(Double(tampon.frameLength) * frequence / tampon.format.sampleRate) + 64
        guard let resultat = AVAudioPCMBuffer(pcmFormat: sortie, frameCapacity: capacite) else { return [] }
        var fourni = false
        var erreur: NSError?
        convertisseur.convert(to: resultat, error: &erreur) { _, statut in
            if fourni {
                statut.pointee = .noDataNow
                return nil
            }
            fourni = true
            statut.pointee = .haveData
            return tampon
        }
        guard erreur == nil, let canal = resultat.floatChannelData?[0] else { return [] }
        return Array(UnsafeBufferPointer(start: canal, count: Int(resultat.frameLength)))
    }
}

/// Lit un fichier audio en mono 16 kHz (mode test uniquement : le fichier vient de l'appelant).
func lireFichier16k(_ url: URL) throws -> [Float] {
    let fichier = try AVAudioFile(forReading: url)
    let format = fichier.processingFormat
    let reech = Reechantillonneur()
    var sortie: [Float] = []
    let bloc: AVAudioFrameCount = 16_384
    while fichier.framePosition < fichier.length {
        guard let tampon = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: bloc) else { break }
        try fichier.read(into: tampon, frameCount: bloc)
        if tampon.frameLength == 0 { break }
        sortie.append(contentsOf: reech.convertir(tampon))
    }
    return sortie
}

func energieRMS(_ echantillons: ArraySlice<Float>) -> Float {
    guard !echantillons.isEmpty else { return 0 }
    var somme: Float = 0
    for x in echantillons { somme += x * x }
    return (somme / Float(echantillons.count)).squareRoot()
}
