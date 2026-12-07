import CoreML
import FluidAudio
import Foundation
import WhisperKit

/// Transcription locale d'un tour de parole (mono 16 kHz). Rien ne quitte le Mac.
protocol Transcripteur: AnyObject {
    var nom: String { get }
    func transcrire(_ echantillons: [Float]) async throws -> String
    func changerConsigne(_ consigne: String)
}

let dossierModeles: URL = {
    let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    return base.appendingPathComponent("Nova/modeles", isDirectory: true)
}()

/// WhisperKit, langue `fr` imposée, avec la consigne de vocabulaire du PC en invite.
final class TranscripteurWhisper: Transcripteur {
    let nom: String
    private let kit: WhisperKit
    private var invite: [Int]?

    /// `modele` : nom WhisperKit (`large-v3-v20240930_turbo`, `large-v3-v20240930_turbo_632MB`...).
    init(modele: String, consigne: String) async throws {
        try FileManager.default.createDirectory(at: dossierModeles, withIntermediateDirectories: true)
        let config = WhisperKitConfig(
            model: modele,
            downloadBase: dossierModeles,
            computeOptions: ModelComputeOptions(audioEncoderCompute: .cpuAndNeuralEngine, textDecoderCompute: .cpuAndNeuralEngine),
            verbose: false,
            logLevel: .error,
            prewarm: true,
            load: true,
            download: true
        )
        kit = try await WhisperKit(config)
        nom = modele.replacingOccurrences(of: "openai_whisper-", with: "")
        changerConsigne(consigne)
    }

    func changerConsigne(_ consigne: String) {
        let texte = consigne.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !texte.isEmpty, let tokenizer = kit.tokenizer else {
            invite = nil
            return
        }
        invite = tokenizer.encode(text: " " + texte).filter { $0 < tokenizer.specialTokens.specialTokenBegin }
    }

    func transcrire(_ echantillons: [Float]) async throws -> String {
        let options = DecodingOptions(
            task: .transcribe,
            language: "fr",
            temperature: 0,
            temperatureFallbackCount: 2,
            usePrefillPrompt: true,
            detectLanguage: false,
            skipSpecialTokens: true,
            withoutTimestamps: true,
            promptTokens: invite,
            suppressBlank: true,
            compressionRatioThreshold: 2.4,
            logProbThreshold: -1.0,
            noSpeechThreshold: 0.6
        )
        let resultats = try await kit.transcribe(audioArray: echantillons, decodeOptions: options)
        return resultats.map(\.text).joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

/// Parakeet TDT v3 (FluidAudio), multilingue dont le français. Pas d'invite de vocabulaire.
final class TranscripteurParakeet: Transcripteur {
    let nom = "parakeet-tdt-0.6b-v3"
    private let asr: AsrManager

    init() async throws {
        let modeles = try await AsrModels.downloadAndLoad(version: .v3)
        asr = AsrManager(config: .default)
        try await asr.loadModels(modeles)
    }

    func changerConsigne(_ consigne: String) {}

    func transcrire(_ echantillons: [Float]) async throws -> String {
        // Parakeet veut au moins une seconde d'audio : on complète par du silence.
        var audio = echantillons
        if audio.count < Int(frequence) { audio.append(contentsOf: [Float](repeating: 0, count: Int(frequence) - audio.count)) }
        var etat = TdtDecoderState.make()
        let resultat = try await asr.transcribe(audio, decoderState: &etat, language: .french)
        return resultat.text.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
