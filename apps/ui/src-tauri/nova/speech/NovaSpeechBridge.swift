import AVFoundation
import Foundation
import Speech

/// Nova builds on Mac: C entry points over NovaSpeechCore (modules/nova-speech) for the Tauri shell.
/// Events go back through one C callback: kind 0 partial, 1 final, 2 level, 3 error, 4 started, 5 log.
public typealias NovaSpeechCallback = @convention(c) (Int32, UnsafePointer<CChar>?, Float, Double) -> Void

private var novaSpeechCallback: NovaSpeechCallback?
private let novaSpeechCore = NovaSpeechCore()

private func emit(_ kind: Int32, _ text: String = "", _ rms: Float = 0, _ duration: Double = 0) {
  guard let callback = novaSpeechCallback else { return }
  text.withCString { callback(kind, $0, rms, duration) }
}

@_cdecl("nova_speech_set_callback")
public func novaSpeechSetCallback(_ callback: NovaSpeechCallback) {
  novaSpeechCallback = callback
  novaSpeechCore.onEvent = { event in
    switch event {
    case .partial(let text): emit(0, text)
    case .final(let text): emit(1, text)
    case .level(let rms, let duration): emit(2, "", rms, duration)
    case .error(let code): emit(3, code)
    case .log(let line): emit(5, line)
    }
  }
}

@_cdecl("nova_speech_is_available")
public func novaSpeechIsAvailable(_ locale: UnsafePointer<CChar>) -> Bool {
  NovaSpeechCore.isAvailable(locale: String(cString: locale))
}

/// Starts asynchronously (authorization first): reports `4` once listening, or `3` with an error code.
@_cdecl("nova_speech_start")
public func novaSpeechStart(_ locale: UnsafePointer<CChar>, _ contextualJson: UnsafePointer<CChar>, _ voiceProcessing: Bool) {
  let localeId = String(cString: locale)
  let terms = (try? JSONDecoder().decode([String].self, from: Data(String(cString: contextualJson).utf8))) ?? []
  emit(5, "start: speech authorization status=\(SFSpeechRecognizer.authorizationStatus().rawValue) (0 undecided, 1 denied, 2 restricted, 3 authorized)")
  NovaSpeechCore.requestAuthorization { granted in
    emit(5, "start: speech authorization granted=\(granted)")
    DispatchQueue.main.async {
      guard granted else { emit(3, "permission-denied"); return }
      do {
        emit(5, "start: microphone authorization=\(AVCaptureDevice.authorizationStatus(for: .audio).rawValue) (0 undecided, 1 restricted, 2 denied, 3 authorized)")
        try novaSpeechCore.start(locale: localeId, contextualStrings: terms, voiceProcessing: voiceProcessing)
        emit(4, novaSpeechCore.voiceProcessingActive ? "voice-processing" : "plain")
      } catch let error as NovaSpeechError {
        emit(3, error.code)
      } catch {
        emit(3, error.localizedDescription)
      }
    }
  }
}

@_cdecl("nova_speech_finish")
public func novaSpeechFinish() {
  DispatchQueue.main.async { novaSpeechCore.finish() }
}

@_cdecl("nova_speech_cancel")
public func novaSpeechCancel() {
  DispatchQueue.main.async { novaSpeechCore.cancel() }
}
