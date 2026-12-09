import AVFoundation
import Foundation

/// Nova builds on Mac: Apple's on-device speech synthesis (AVSpeechSynthesizer) for Nova's spoken
/// replies, with the system voices the user installed (Premium voices included).
/// One utterance at a time: a new one, or `nova_voix_arreter`, ends the current one.
/// The end of each utterance goes back through one C callback: (token, 1 finished / 0 stopped).
public typealias NovaVoixCallback = @convention(c) (Int64, Int32) -> Void

private var novaVoixCallback: NovaVoixCallback?

private final class Diseur: NSObject, AVSpeechSynthesizerDelegate {
  let synthese = AVSpeechSynthesizer()
  private var jetons: [ObjectIdentifier: Int64] = [:]

  override init() {
    super.init()
    synthese.delegate = self
  }

  func dire(_ texte: String, voix: String, jeton: Int64) {
    if synthese.isSpeaking { synthese.stopSpeaking(at: .immediate) }
    let enonce = AVSpeechUtterance(string: texte)
    enonce.voice = AVSpeechSynthesisVoice(identifier: voix)
    jetons[ObjectIdentifier(enonce)] = jeton
    synthese.speak(enonce)
  }

  private func finir(_ enonce: AVSpeechUtterance, _ fini: Bool) {
    guard let jeton = jetons.removeValue(forKey: ObjectIdentifier(enonce)) else { return }
    novaVoixCallback?(jeton, fini ? 1 : 0)
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    finir(utterance, true)
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
    finir(utterance, false)
  }
}

private let diseur = Diseur()

@_cdecl("nova_voix_set_callback")
public func novaVoixSetCallback(_ callback: NovaVoixCallback) {
  novaVoixCallback = callback
}

/// The installed voices for `langue` (« fr »), as JSON `[{id, nom, langue, qualite}]`, qualite being
/// `premium`, `enhanced` or `default`. Freed with `nova_voix_liberer`.
@_cdecl("nova_voix_liste")
public func novaVoixListe(_ langue: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar>? {
  let prefixe = String(cString: langue).lowercased()
  let voix = AVSpeechSynthesisVoice.speechVoices()
    .filter { $0.language.lowercased().hasPrefix(prefixe) }
    .map { voix -> [String: String] in
      let qualite: String
      switch voix.quality {
      case .premium: qualite = "premium"
      case .enhanced: qualite = "enhanced"
      default: qualite = "default"
      }
      return ["id": voix.identifier, "nom": voix.name, "langue": voix.language, "qualite": qualite]
    }
  guard let data = try? JSONSerialization.data(withJSONObject: voix), let texte = String(data: data, encoding: .utf8) else {
    return nil
  }
  return strdup(texte)
}

@_cdecl("nova_voix_liberer")
public func novaVoixLiberer(_ pointeur: UnsafeMutablePointer<CChar>?) {
  free(pointeur)
}

/// Speaks `texte` with the voice `voix` (an identifier from the list). Its end comes through the callback.
@_cdecl("nova_voix_dire")
public func novaVoixDire(_ voix: UnsafePointer<CChar>, _ texte: UnsafePointer<CChar>, _ jeton: Int64) {
  let voix = String(cString: voix)
  let texte = String(cString: texte)
  DispatchQueue.main.async { diseur.dire(texte, voix: voix, jeton: jeton) }
}

@_cdecl("nova_voix_arreter")
public func novaVoixArreter() {
  DispatchQueue.main.async { _ = diseur.synthese.stopSpeaking(at: .immediate) }
}
