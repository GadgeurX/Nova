import AVFoundation
import Foundation

/// Records one dictation on the watch (AAC 16 kHz mono, small enough for the cellular network).
/// The PC transcribes it with Whisper (`POST /distant/v1/message-vocal`).
@MainActor
final class NovaEnregistreur {
    /// Upper bound of one dictation; the PC accepts up to 2 MB (about 8 min at this bitrate).
    static let dureeMaximale: TimeInterval = 120

    private var enregistreur: AVAudioRecorder?
    private let fichier = FileManager.default.temporaryDirectory.appendingPathComponent("nova-dictee.m4a")

    enum Erreur: Error { case microRefuse, demarrageImpossible }

    func demarrer() async throws {
        guard await Self.autorisation() else { throw Erreur.microRefuse }
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.record, mode: .default)
        try session.setActive(true)
        try? FileManager.default.removeItem(at: fichier)
        let reglages: [String: Any] = [
            AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVSampleRateKey: 16_000,
            AVNumberOfChannelsKey: 1,
            AVEncoderBitRateKey: 32_000,
        ]
        let enregistreur = try AVAudioRecorder(url: fichier, settings: reglages)
        guard enregistreur.record(forDuration: Self.dureeMaximale) else { throw Erreur.demarrageImpossible }
        self.enregistreur = enregistreur
    }

    /// Stops and returns the recording.
    func terminer() -> Data? {
        enregistreur?.stop()
        enregistreur = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        defer { try? FileManager.default.removeItem(at: fichier) }
        return try? Data(contentsOf: fichier)
    }

    func annuler() {
        enregistreur?.stop()
        enregistreur?.deleteRecording()
        enregistreur = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    var duree: TimeInterval { enregistreur?.currentTime ?? 0 }

    private static func autorisation() async -> Bool {
        switch AVAudioApplication.shared.recordPermission {
        case .granted: return true
        case .denied: return false
        default: return await AVAudioApplication.requestRecordPermission()
        }
    }
}
