import AVFoundation
import Foundation
import Speech

/// Nova builds: on-device French dictation copied from Fred (JarvisBody, main):
/// `AppleTranscriber` (SFSpeechRecognizer, chained segments, 3 s safety net on finish) and
/// `LiveDictationJoiner` (Apple restarts from zero after a pause; closed utterances are kept).
/// Added for Nova: the microphone goes through Apple's voice processing (echo cancellation and noise
/// reduction) when the device accepts it, otherwise it falls back to the plain input like Fred.
/// Shared by the iOS Expo module and the Mac (Tauri) bridge.
public final class NovaSpeechCore {
  public enum Event {
    case partial(String)
    case final(String)
    /// RMS of one microphone block and its duration in seconds (end of speech is decided in JS).
    case level(Float, Double)
    case error(String)
    /// Diagnostic line (never the dictated text).
    case log(String)
  }

  public var onEvent: ((Event) -> Void)?

  private let lock = NSLock()
  private var recognizer: SFSpeechRecognizer?
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var task: SFSpeechRecognitionTask?
  private var generation = 0
  private var lastText = ""
  private var delivered = true
  private var finishing = false
  private var joiner = NovaDictationJoiner()
  private var vocabulary: [String] = []
  private var segmentStartedAt = Date()
  private let engine = AVAudioEngine()
  private var engineRunning = false
  /// Whether the microphone runs with Apple's voice processing for the current dictation.
  public private(set) var voiceProcessingActive = false

  public init() {}

  public static func isAvailable(locale: String) -> Bool {
    SFSpeechRecognizer(locale: Locale(identifier: locale))?.isAvailable ?? false
  }

  /// Asks for speech recognition when not decided yet; calls back with the answer (any thread).
  public static func requestAuthorization(_ done: @escaping (Bool) -> Void) {
    switch SFSpeechRecognizer.authorizationStatus() {
    case .authorized: done(true)
    case .notDetermined: SFSpeechRecognizer.requestAuthorization { done($0 == .authorized) }
    default: done(false)
    }
  }

  /// Starts a dictation. Throws a short error code when it cannot start.
  public func start(locale: String, contextualStrings: [String], voiceProcessing: Bool) throws {
    cancel()
    let recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale))
    guard let recognizer, recognizer.isAvailable else { throw NovaSpeechError.code("unavailable") }
    lock.lock()
    self.recognizer = recognizer
    vocabulary = Array(contextualStrings.prefix(100))
    generation += 1
    let gen = generation
    lastText = ""; joiner.reset(); finishing = false; delivered = false
    lock.unlock()
    loggedFirstBuffer = false
    monoConverter = nil
    monoFormat = nil
    blocksSent = 0
    log("recognizer fr-FR onDevice=\(recognizer.supportsOnDeviceRecognition)")
    do {
      try startMicrophone(voiceProcessing: voiceProcessing)
    } catch {
      cancel()
      throw NovaSpeechError.code("microphone: \(error.localizedDescription)")
    }
    startSegment(gen: gen)
  }

  /// Ends the dictation: the final text arrives as `.final` (at the latest 3 s later).
  public func finish() {
    stopMicrophone()
    lock.lock(); let r = request; let gen = generation; finishing = true; lock.unlock()
    guard let r else {
      lock.lock(); let last = lastText; lock.unlock()
      deliver(gen: gen, text: last)
      return
    }
    r.endAudio()
    DispatchQueue.global().asyncAfter(deadline: .now() + 3) { [weak self] in
      guard let self else { return }
      self.lock.lock(); let last = self.lastText; self.lock.unlock()
      self.deliver(gen: gen, text: last)
    }
  }

  /// Ends without delivering anything.
  public func cancel() {
    stopMicrophone()
    lock.lock()
    generation += 1
    let t = task, r = request
    task = nil; request = nil; delivered = true
    lock.unlock()
    r?.endAudio()
    t?.cancel()
  }

  // MARK: Microphone

  private func startMicrophone(voiceProcessing: Bool) throws {
    #if os(iOS)
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth, .duckOthers])
    try session.setActive(true, options: .notifyOthersOnDeactivation)
    #endif
    if voiceProcessing {
      do {
        try runEngine(voiceProcessing: true)
        log("microphone started with Apple voice processing")
        return
      } catch {
        // Voice processing refused (Fred's Mac): plain input, like Fred.
        log("voice processing refused: \(error.localizedDescription); plain input")
        teardownEngine()
      }
    }
    try runEngine(voiceProcessing: false)
    log("microphone started without voice processing")
  }

  private var loggedFirstBuffer = false

  private func log(_ line: String) {
    DispatchQueue.main.async { [weak self] in self?.onEvent?(.log(line)) }
  }

  private func runEngine(voiceProcessing: Bool) throws {
    let input = engine.inputNode
    if input.isVoiceProcessingEnabled != voiceProcessing {
      try input.setVoiceProcessingEnabled(voiceProcessing)
    }
    if voiceProcessing, #available(iOS 17.0, macOS 14.0, *) {
      input.voiceProcessingOtherAudioDuckingConfiguration =
        AVAudioVoiceProcessingOtherAudioDuckingConfiguration(enableAdvancedDucking: false, duckingLevel: .min)
    }
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else { throw NovaSpeechError.code("no-input") }
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
      self?.append(buffer)
    }
    engine.prepare()
    try engine.start()
    engineRunning = true
    voiceProcessingActive = voiceProcessing
  }

  private func teardownEngine() {
    engine.inputNode.removeTap(onBus: 0)
    if engine.isRunning { engine.stop() }
    if engine.inputNode.isVoiceProcessingEnabled { try? engine.inputNode.setVoiceProcessingEnabled(false) }
    engineRunning = false
  }

  private func stopMicrophone() {
    guard engineRunning else { return }
    teardownEngine()
  }

  private var monoConverter: AVAudioConverter?
  private var monoFormat: AVAudioFormat?

  /// The recognizer is given mono Float32: with Apple's voice processing the input node can deliver
  /// several channels, which the recognizer silently ignores (no text at all).
  private func recognizerBuffer(_ buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer {
    let format = buffer.format
    if format.channelCount == 1, format.commonFormat == .pcmFormatFloat32 { return buffer }
    if monoFormat?.sampleRate != format.sampleRate || monoConverter?.inputFormat != format {
      monoFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: format.sampleRate, channels: 1, interleaved: false)
      monoConverter = monoFormat.flatMap { AVAudioConverter(from: format, to: $0) }
    }
    guard let converter = monoConverter, let monoFormat,
          let out = AVAudioPCMBuffer(pcmFormat: monoFormat, frameCapacity: buffer.frameLength) else { return buffer }
    var consumed = false
    var error: NSError?
    converter.convert(to: out, error: &error) { _, status in
      if consumed { status.pointee = .noDataNow; return nil }
      consumed = true
      status.pointee = .haveData
      return buffer
    }
    return error == nil && out.frameLength > 0 ? out : buffer
  }

  private var blocksSent = 0

  private func append(_ buffer: AVAudioPCMBuffer) {
    let mono = recognizerBuffer(buffer)
    lock.lock(); let r = request; lock.unlock()
    if let r {
      r.append(mono)
      blocksSent += 1
      if blocksSent % 200 == 0 { log("audio blocks sent to the recognizer: \(blocksSent)") }
    }
    if !loggedFirstBuffer {
      loggedFirstBuffer = true
      let f = buffer.format
      log("first audio buffer: \(buffer.frameLength) frames at \(Int(f.sampleRate)) Hz, \(f.channelCount) channel(s), format \(f.commonFormat.rawValue), interleaved \(f.isInterleaved); recognizer gets \(mono.format.channelCount) channel(s)")
    }
    guard let channel = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return }
    let count = Int(buffer.frameLength)
    var sum: Float = 0
    for index in 0..<count { sum += channel[index] * channel[index] }
    let rms = (sum / Float(count)).squareRoot()
    let duration = Double(count) / buffer.format.sampleRate
    DispatchQueue.main.async { [weak self] in self?.onEvent?(.level(rms, duration)) }
  }

  // MARK: Recognition (Fred's AppleTranscriber)

  private func startSegment(gen: Int) {
    lock.lock(); let recognizer = self.recognizer; let vocabulary = self.vocabulary; lock.unlock()
    guard let recognizer else { return }
    let req = SFSpeechAudioBufferRecognitionRequest()
    req.shouldReportPartialResults = true
    req.taskHint = .dictation
    req.addsPunctuation = true
    req.contextualStrings = vocabulary
    if recognizer.supportsOnDeviceRecognition { req.requiresOnDeviceRecognition = true }
    lock.lock()
    guard gen == generation, !delivered else { lock.unlock(); return }
    request = req; segmentStartedAt = Date()
    lock.unlock()

    let t = recognizer.recognitionTask(with: req) { [weak self] result, error in
      guard let self else { return }
      self.lock.lock()
      let current = gen == self.generation && self.request === req
      let finishing = self.finishing
      let age = Date().timeIntervalSince(self.segmentStartedAt)
      self.lock.unlock()
      guard current else { return }
      if let result {
        // A result with metadata closes the utterance; what follows restarts from zero and is appended.
        let ended = result.isFinal || result.speechRecognitionMetadata != nil
        self.lock.lock()
        let raw = result.bestTranscription.formattedString
        let text = self.joiner.update(raw, utteranceEnded: ended)
        self.lastText = text
        self.lock.unlock()
        // Lengths only (never the text): lets a cut or a reset of the recognition be seen in the log.
        self.log("result: \(raw.count) chars heard, \(text.count) joined, final=\(result.isFinal) closed=\(ended)")
        if result.isFinal {
          if finishing { self.deliver(gen: gen, text: text) } else { self.continueAfterSegment(gen: gen) }
        } else {
          DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.lock.lock(); let ok = gen == self.generation && !self.delivered; self.lock.unlock()
            if ok { self.onEvent?(.partial(text)) }
          }
        }
      } else if error != nil {
        self.lock.lock(); let last = self.lastText; self.lock.unlock()
        // Immediate error (recognition unavailable): deliver rather than loop.
        if finishing || age < 1 { self.deliver(gen: gen, text: last) } else { self.continueAfterSegment(gen: gen) }
      }
    }
    lock.lock(); if gen == generation, request === req { task = t } else { t.cancel() }; lock.unlock()
  }

  private func continueAfterSegment(gen: Int) {
    lock.lock()
    guard gen == generation, !delivered, !finishing else { lock.unlock(); return }
    joiner.closeCurrent()
    let old = task; task = nil; request = nil
    lock.unlock()
    old?.cancel()
    startSegment(gen: gen)
  }

  private func deliver(gen: Int, text: String) {
    lock.lock()
    guard gen == generation, !delivered else { lock.unlock(); return }
    delivered = true
    request = nil
    let t = task; task = nil
    lock.unlock()
    t?.cancel()
    stopMicrophone()
    log("delivered after \(blocksSent) audio blocks")
    DispatchQueue.main.async { [weak self] in self?.onEvent?(.final(text)) }
  }
}

public enum NovaSpeechError: Error {
  case code(String)

  public var code: String {
    switch self { case .code(let value): return value }
  }
}

/// Fred's `LiveDictationJoiner`: Apple closes an utterance after about a second of silence and then
/// restarts from zero in the same task. Closed utterances are kept and what follows is appended.
struct NovaDictationJoiner {
  private(set) var committed = ""
  private var current = ""
  private var lastClosed: (before: String, text: String)?

  mutating func reset() { committed = ""; current = ""; lastClosed = nil }

  mutating func update(_ text: String, utteranceEnded: Bool) -> String {
    if let closed = lastClosed {
      lastClosed = nil
      if Self.extends(text, closed.text) { committed = closed.before }
    } else if Self.looksRestarted(previous: current, new: text) {
      committed = Self.join(committed, current)
    }
    if utteranceEnded {
      lastClosed = (committed, text)
      committed = Self.join(committed, text)
      current = ""
      return committed
    }
    current = text
    return Self.join(committed, text)
  }

  mutating func closeCurrent() {
    lastClosed = nil
    committed = Self.join(committed, current)
    current = ""
  }

  static func join(_ a: String, _ b: String) -> String {
    let a = a.trimmingCharacters(in: .whitespacesAndNewlines), b = b.trimmingCharacters(in: .whitespacesAndNewlines)
    if a.isEmpty { return b }
    if b.isEmpty { return a }
    return a + " " + b
  }

  static func words(_ s: String) -> [String] {
    s.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: Locale(identifier: "fr_FR"))
      .split { !($0.isLetter || $0.isNumber) }.map(String.init)
  }

  static func extends(_ new: String, _ closed: String) -> Bool {
    let n = words(new), c = words(closed)
    guard !c.isEmpty, n.count >= c.count else { return false }
    let k = min(c.count, 4)
    let differing = zip(n.prefix(k), c.prefix(k)).filter { $0 != $1 }.count
    return differing <= (k >= 3 ? 1 : 0)
  }

  static func looksRestarted(previous: String, new: String) -> Bool {
    let p = words(previous), n = words(new)
    guard p.count >= 3, !n.isEmpty, n.count * 2 <= p.count else { return false }
    return n.first != p.first
  }
}
