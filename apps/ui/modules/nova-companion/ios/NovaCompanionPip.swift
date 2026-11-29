import AVFoundation
import AVKit
import os
import UIKit

/// Picture in Picture showing the animated pet, started automatically when the app goes to the
/// background. Uses the video call content source, which accepts any view (iOS 15+).
final class NovaCompanionPip: NSObject, AVPictureInPictureControllerDelegate {
  private var controller: AVPictureInPictureController?
  private var sourceView: UIView?
  private var contentController: UIViewController?
  private let imageView = UIImageView()
  private let stateLabel = UILabel()
  private let titleLabel = UILabel()
  private static let log = Logger(subsystem: "fr.gadgeurx.nova", category: "NovaCompanion")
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
    content.view.backgroundColor = UIColor(white: 0.08, alpha: 1)
    layOut(in: content.view)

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

  /// Pet centered on top, a short state line and the session title below, on a plain dark background.
  private func layOut(in view: UIView) {
    imageView.contentMode = .scaleAspectFit
    imageView.layer.magnificationFilter = .nearest

    stateLabel.font = .systemFont(ofSize: 10, weight: .semibold)
    stateLabel.textColor = .white
    titleLabel.font = .systemFont(ofSize: 9)
    titleLabel.textColor = UIColor(white: 0.75, alpha: 1)
    for label in [stateLabel, titleLabel] {
      label.textAlignment = .center
      label.numberOfLines = 1
      label.lineBreakMode = .byTruncatingTail
      label.adjustsFontSizeToFitWidth = true
      label.minimumScaleFactor = 0.7
    }

    let stack = UIStackView(arrangedSubviews: [imageView, stateLabel, titleLabel])
    stack.axis = .vertical
    stack.alignment = .fill
    stack.spacing = 1
    stack.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(stack)
    imageView.setContentHuggingPriority(.defaultLow, for: .vertical)
    imageView.setContentCompressionResistancePriority(.defaultLow, for: .vertical)
    NSLayoutConstraint.activate([
      stack.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 4),
      stack.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -4),
      stack.topAnchor.constraint(equalTo: view.topAnchor, constant: 4),
      stack.bottomAnchor.constraint(equalTo: view.bottomAnchor, constant: -4),
    ])
  }

  func showText(state: String, stateLabel text: String, title: String) {
    stateLabel.text = text
    titleLabel.text = title
    titleLabel.isHidden = title.isEmpty
    let background = UIApplication.shared.applicationState == .background
    Self.log.notice("pip state=\(state, privacy: .public) background=\(background, privacy: .public) active=\(self.isActive, privacy: .public)")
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
    let size = contentController?.view.bounds.size ?? .zero
    Self.log.notice("pip started size=\(Int(size.width), privacy: .public)x\(Int(size.height), privacy: .public)")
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
