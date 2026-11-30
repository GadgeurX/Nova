import ExpoModulesCore

struct NovaSpeechStartOptions: Record {
  @Field var locale: String = "fr-FR"
  @Field var contextualStrings: [String] = []
  @Field var voiceProcessing: Bool = true
}

/// Nova builds: Fred's on-device dictation for the iPhone (see NovaSpeechCore).
public final class NovaSpeechModule: Module {
  private lazy var core: NovaSpeechCore = {
    let core = NovaSpeechCore()
    core.onEvent = { [weak self] event in
      guard let self else { return }
      switch event {
      case .partial(let text): self.sendEvent("onSpeech", ["type": "partial", "text": text])
      case .final(let text): self.sendEvent("onSpeech", ["type": "final", "text": text])
      case .level(let rms, let duration): self.sendEvent("onSpeech", ["type": "level", "rms": rms, "duration": duration])
      case .error(let code): self.sendEvent("onSpeech", ["type": "error", "code": code])
      case .log(let line): self.sendEvent("onSpeech", ["type": "log", "text": line])
      }
    }
    return core
  }()

  public func definition() -> ModuleDefinition {
    Name("NovaSpeech")
    Events("onSpeech")

    Function("isAvailable") { (locale: String) -> Bool in
      NovaSpeechCore.isAvailable(locale: locale)
    }

    /// Resolves with an error code, or nil once the dictation runs.
    AsyncFunction("start") { (options: NovaSpeechStartOptions, promise: Promise) in
      NovaSpeechCore.requestAuthorization { granted in
        DispatchQueue.main.async {
          guard granted else { promise.resolve("permission-denied"); return }
          do {
            try self.core.start(
              locale: options.locale,
              contextualStrings: options.contextualStrings,
              voiceProcessing: options.voiceProcessing
            )
            promise.resolve(nil)
          } catch let error as NovaSpeechError {
            promise.resolve(error.code)
          } catch {
            promise.resolve(error.localizedDescription)
          }
        }
      }
    }

    Function("finish") { self.core.finish() }
    Function("cancel") { self.core.cancel() }
    Function("voiceProcessingActive") { () -> Bool in self.core.voiceProcessingActive }
    // Nova: diagnostic line appended to Documents/nova-speech.log (read with `xcrun devicectl device
    // copy from --domain-type appDataContainer`). Never contains the dictated text.
    Function("log") { (line: String) in
      let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
      guard let url = dir?.appendingPathComponent("nova-speech.log") else { return }
      let stamp = Int(Date().timeIntervalSince1970 * 1000)
      let data = Data("\(stamp) \(String(line.prefix(500)))\n".utf8)
      if let handle = try? FileHandle(forWritingTo: url) {
        handle.seekToEndOfFile()
        handle.write(data)
        try? handle.close()
      } else {
        try? data.write(to: url)
      }
    }
  }
}
