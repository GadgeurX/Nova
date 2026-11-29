import AVFoundation
import AVKit
import UIKit

/// Picture in Picture showing the animated pet, started automatically when the app goes to the
/// background. Uses the video call content source, which accepts any view (iOS 15+).
final class NovaCompanionPip: NSObject, AVPictureInPictureControllerDelegate {
  private var controller: AVPictureInPictureController?
  private var sourceView: UIView?
  private var contentController: UIViewController?
  private let imageView = UIImageView()
  private var possibleObservation: NSKeyValueObservation?
  private(set) var lastError: String?
  var onStatus: ((String, String?) -> Void)?

  var isActive: Bool { controller?.isPictureInPictureActive ?? false }
  var isPossible: Bool { controller?.isPictureInPicturePossible ?? false }

  static var isSupported: Bool {
    if #available(iOS 15.0, *) { return AVPictureInPictureController.isPictureInPictureSupported() }
    return false
  }

  func enable(size: CGSize) -> String? {
    guard #available(iOS 15.0, *) else { return "ios-version" }
    guard Self.isSupported else { return "unsupported" }
    if controller != nil { return nil }
    guard let window = Self.keyWindow() else { return "no-window" }

    activateAudioSessionIfIdle()

    let source = UIView(frame: CGRect(x: 0, y: window.bounds.height - 2, width: 2, height: 2))
    source.backgroundColor = .clear
    source.isUserInteractionEnabled = false
    window.addSubview(source)

    let content = AVPictureInPictureVideoCallViewController()
    content.preferredContentSize = size
    imageView.contentMode = .scaleAspectFit
    imageView.frame = content.view.bounds
    imageView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    content.view.backgroundColor = .clear
    content.view.addSubview(imageView)

    let pip = AVPictureInPictureController(
      contentSource: .init(activeVideoCallSourceView: source, contentViewController: content)
    )
    pip.canStartPictureInPictureAutomaticallyFromInline = true
    pip.delegate = self
    possibleObservation = pip.observe(\.isPictureInPicturePossible, options: [.initial, .new]) { [weak self] pip, _ in
      self?.onStatus?(pip.isPictureInPicturePossible ? "possible" : "not-possible", nil)
    }

    sourceView = source
    contentController = content
    controller = pip
    return nil
  }

  func disable() {
    if controller?.isPictureInPictureActive == true { controller?.stopPictureInPicture() }
    possibleObservation = nil
    controller = nil
    contentController = nil
    sourceView?.removeFromSuperview()
    sourceView = nil
  }

  func show(frames: [UIImage], duration: TimeInterval) {
    imageView.stopAnimating()
    imageView.animationImages = frames.count > 1 ? frames : nil
    imageView.image = frames.first
    imageView.animationDuration = duration
    imageView.animationRepeatCount = 0
    if frames.count > 1 { imageView.startAnimating() }
  }

  /// PiP needs an active audio session. Voice features configure their own: only an idle default
  /// session (ambient / solo ambient) is switched to playback mixed with others.
  private func activateAudioSessionIfIdle() {
    let session = AVAudioSession.sharedInstance()
    if session.category == .ambient || session.category == .soloAmbient {
      try? session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
    }
    do {
      try session.setActive(true)
    } catch {
      lastError = "audio-session: \(error.localizedDescription)"
    }
  }

  private static func keyWindow() -> UIWindow? {
    UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap { $0.windows }
      .first { $0.isKeyWindow }
  }

  func pictureInPictureControllerDidStartPictureInPicture(_ controller: AVPictureInPictureController) {
    onStatus?("started", nil)
  }

  func pictureInPictureControllerDidStopPictureInPicture(_ controller: AVPictureInPictureController) {
    onStatus?("stopped", nil)
  }

  func pictureInPictureController(
    _ controller: AVPictureInPictureController,
    failedToStartPictureInPictureWithError error: Error
  ) {
    lastError = error.localizedDescription
    onStatus?("failed", error.localizedDescription)
  }
}
