import FluidAudio
import Foundation

struct Tour {
    let debut: Int
    let fin: Int
    let locuteur: String
}

/// Diarisation FluidAudio : identifiants locaux stables pendant une session d'écoute, et empreinte
/// vocale (256 floats) pour chaque tour assez long. Le regroupement global se fait sur le PC.
final class Locuteurs {
    private let diarizer: DiarizerManager

    init() async throws {
        let modeles = try await DiarizerModels.downloadIfNeeded()
        diarizer = DiarizerManager(config: DiarizerConfig(clusteringThreshold: 0.6, minSpeechDuration: 0.5, minSilenceGap: 0.3))
        diarizer.initialize(models: modeles)
    }

    /// Nouvelle session d'écoute : on oublie les voix de la précédente.
    func oublier() {
        diarizer.speakerManager.removeSpeakers(where: { _ in true }, keepIfPermanent: false)
    }

    /// Découpe un passage de parole en tours par locuteur (indices en échantillons, relatifs au passage).
    func tours(_ audio: [Float]) -> [Tour] {
        let total = audio.count
        guard let resultat = try? diarizer.performCompleteDiarization(audio) else { return [] }
        var tours: [Tour] = []
        for segment in resultat.segments.sorted(by: { $0.startTimeSeconds < $1.startTimeSeconds }) {
            let debut = max(0, Int(Double(segment.startTimeSeconds) * frequence))
            let fin = min(total, Int(Double(segment.endTimeSeconds) * frequence))
            guard fin > debut else { continue }
            let ref = Locuteurs.reference(segment.speakerId)
            if let dernier = tours.last, dernier.locuteur == ref {
                tours[tours.count - 1] = Tour(debut: dernier.debut, fin: fin, locuteur: ref)
            } else {
                tours.append(Tour(debut: debut, fin: fin, locuteur: ref))
            }
        }
        return Locuteurs.etendre(Locuteurs.fusionnerCourts(tours), total: total)
    }

    func empreinte(_ audio: ArraySlice<Float>) -> [Float]? {
        try? diarizer.extractSpeakerEmbedding(from: Array(audio))
    }

    static func reference(_ id: String) -> String {
        id.first?.isLetter == true ? id.replacingOccurrences(of: " ", with: "") : "S\(id)"
    }

    /// Un tour de moins de 2 s est rattaché à son voisin : couper une phrase en deux coûte plus
    /// cher (deux transcriptions sans contexte) qu'un tour mal attribué.
    static func fusionnerCourts(_ tours: [Tour]) -> [Tour] {
        let minimum = Int(2.0 * frequence)
        var sortie: [Tour] = []
        for tour in tours {
            if let dernier = sortie.last, tour.fin - tour.debut < minimum {
                sortie[sortie.count - 1] = Tour(debut: dernier.debut, fin: tour.fin, locuteur: dernier.locuteur)
            } else if let dernier = sortie.last, dernier.fin - dernier.debut < minimum {
                sortie[sortie.count - 1] = Tour(debut: dernier.debut, fin: tour.fin, locuteur: tour.locuteur)
            } else {
                sortie.append(tour)
            }
        }
        return sortie
    }

    /// Les tours couvrent tout le passage : le début va au premier, les trous au tour précédent.
    static func etendre(_ tours: [Tour], total: Int) -> [Tour] {
        guard !tours.isEmpty else { return [] }
        var sortie: [Tour] = []
        for (i, tour) in tours.enumerated() {
            let debut = i == 0 ? 0 : tour.debut
            let fin = i == tours.count - 1 ? total : tours[i + 1].debut
            sortie.append(Tour(debut: debut, fin: max(fin, debut), locuteur: tour.locuteur))
        }
        return sortie
    }
}
