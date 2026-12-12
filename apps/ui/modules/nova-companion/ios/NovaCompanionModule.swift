import ExpoModulesCore
import UIKit
#if canImport(ActivityKit)
import ActivityKit
#endif

struct NovaCompanionSpriteRow: Record {
  @Field var state: String = "idle"
  @Field var row: Int = 0
  @Field var frames: Int = 1
  @Field var durationsMs: [Double] = []
}

struct NovaCompanionSpriteConfig: Record {
  @Field var uri: String = ""
  @Field var cellWidth: Int = 192
  @Field var cellHeight: Int = 208
  @Field var rows: [NovaCompanionSpriteRow] = []
}

struct NovaCompanionPipContent: Record {
  @Field var state: String = "idle"
  @Field var stateLabel: String = ""
  @Field var title: String = ""
}

/// Nova builds: the pet companion outside the app (Live Activity and Picture in Picture).
public final class NovaCompanionModule: Module {
  private static let liveActivityStates = ["idle", "running", "waiting", "failed", "review"]
  private var sprites: NovaCompanionSprites?
  private var pipState = "idle"
  private lazy var pip: NovaCompanionPip = {
    let pip = NovaCompanionPip()
    pip.onStatus = { [weak self] status, error in
      self?.sendEvent("onPipStatus", ["status": status, "error": error as Any])
    }
    return pip
  }()

  public func definition() -> ModuleDefinition {
    Name("NovaCompanion")
    Events("onPipStatus", "onActivityPushToken")

    // Start collecting the tokens as soon as the module loads (the app may be woken in the background
    // by a push started activity); they are kept and sent to JS on each observe call.
    OnCreate {
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) { DispatchQueue.main.async { self.startObservingPushTokens() } }
      #endif
    }

    /// APNs environment of this build (from the embedded provisioning profile): sandbox or production.
    Function("apnsEnvironment") { () -> String in
      Self.apnsEnvironment()
    }

    /// Sends the known push tokens (push to start on iOS 17.2+, and the update token of each running
    /// activity) as onActivityPushToken events, then any new one as it comes. Called on each app
    /// launch and return to the foreground, so a token the PC missed goes again.
    AsyncFunction("observeActivityPushTokens") { () -> Void in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        self.startObservingPushTokens()
        self.resendKnownTokens()
      }
      #endif
    }.runOnQueue(.main)

    /// The PC alone starts, updates and ends the Live Activity. If several piled up (push started
    /// while the PC had no update token), keep the one whose token the PC has, or the newest.
    AsyncFunction("keepSingleActivity") { () async in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        let activities = Activity<NovaCompanionAttributes>.activities
        guard activities.count > 1 else { return }
        let known = await MainActor.run { Set(self.activityTokens.keys) }
        let keep = activities.last(where: { known.contains($0.id) }) ?? activities.last
        for activity in activities where activity.id != keep?.id {
          await activity.end(nil, dismissalPolicy: .immediate)
        }
      }
      #endif
    }

    AsyncFunction("configureSprites") { (config: NovaCompanionSpriteConfig) -> Bool in
      if self.sprites?.sourceUri == config.uri { return true }
      let rows = config.rows.map {
        NovaCompanionSprites.Row(state: $0.state, row: $0.row, frames: $0.frames, durationsMs: $0.durationsMs)
      }
      guard let sprites = NovaCompanionSprites(
        uri: config.uri, cellWidth: config.cellWidth, cellHeight: config.cellHeight, rows: rows
      ) else { return false }
      self.sprites = sprites
      if let directory = Self.sharedFramesDirectory() {
        sprites.exportStillFrames(to: directory, states: Self.liveActivityStates, height: 104)
      }
      self.showPipFrames()
      return true
    }.runOnQueue(.main)

    Function("liveActivitiesEnabled") { () -> Bool in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) { return ActivityAuthorizationInfo().areActivitiesEnabled }
      #endif
      return false
    }

    AsyncFunction("endActivity") { () async in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        for activity in Activity<NovaCompanionAttributes>.activities {
          await activity.end(nil, dismissalPolicy: .immediate)
        }
      }
      #endif
    }

    Function("pipSupported") { () -> Bool in
      NovaCompanionPip.isSupported
    }

    /// Returns an error code or nil.
    AsyncFunction("setPipEnabled") { (enabled: Bool) -> String? in
      if !enabled {
        self.pip.disable()
        return nil
      }
      // Smallest start size; iOS applies its own minimum, then keeps the size the user picks.
      if let error = self.pip.enable(size: CGSize(width: 80, height: 100)) { return error }
      self.showPipFrames()
      return self.pip.lastError
    }.runOnQueue(.main)

    AsyncFunction("setPipContent") { (content: NovaCompanionPipContent) in
      self.pip.showText(state: content.state, stateLabel: content.stateLabel, title: content.title)
      if self.pipState == content.state { return }
      self.pipState = content.state
      self.showPipFrames()
    }.runOnQueue(.main)

    Function("pipStatus") { () -> [String: Any] in
      ["active": self.pip.isActive, "possible": self.pip.isPossible, "error": self.pip.lastError as Any]
    }
  }

  // Main queue only.
  private var observingPushTokens = false
  private var observedActivityIds = Set<String>()
  private var startToken: String?
  /// Update token of each running activity, by activity id.
  private var activityTokens: [String: String] = [:]
  private lazy var env = Self.apnsEnvironment()

  private func sendToken(type: String, token: String) {
    sendEvent("onActivityPushToken", ["type": type, "token": token, "env": env])
  }

  private func resendKnownTokens() {
    if let startToken { sendToken(type: "demarrage", token: startToken) }
    for token in activityTokens.values { sendToken(type: "activite", token: token) }
  }

  #if canImport(ActivityKit)
  @available(iOS 16.2, *)
  private func startObservingPushTokens() {
    for activity in Activity<NovaCompanionAttributes>.activities { observe(activity) }
    if observingPushTokens { return }
    observingPushTokens = true
    if #available(iOS 17.2, *) {
      Task { [weak self] in
        for await data in Activity<NovaCompanionAttributes>.pushToStartTokenUpdates {
          let token = Self.hex(data)
          await MainActor.run {
            self?.startToken = token
            self?.sendToken(type: "demarrage", token: token)
          }
        }
      }
    }
    Task { [weak self] in
      for await activity in Activity<NovaCompanionAttributes>.activityUpdates {
        await MainActor.run { self?.observe(activity) }
      }
    }
  }

  @available(iOS 16.2, *)
  private func observe(_ activity: Activity<NovaCompanionAttributes>) {
    if observedActivityIds.contains(activity.id) { return }
    observedActivityIds.insert(activity.id)
    let id = activity.id
    Task { [weak self] in
      for await data in activity.pushTokenUpdates {
        let token = Self.hex(data)
        await MainActor.run {
          self?.activityTokens[id] = token
          self?.sendToken(type: "activite", token: token)
        }
      }
    }
    Task { [weak self] in
      for await state in activity.activityStateUpdates where state == .ended || state == .dismissed {
        await MainActor.run { _ = self?.activityTokens.removeValue(forKey: id) }
      }
    }
  }
  #endif

  static func hex(_ data: Data) -> String {
    data.map { String(format: "%02x", $0) }.joined()
  }

  static func apnsEnvironment() -> String {
    guard
      let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
      let raw = try? Data(contentsOf: url),
      let text = String(data: raw, encoding: .isoLatin1)
    else { return "production" }
    let pattern = "<key>aps-environment</key>\\s*<string>development</string>"
    return text.range(of: pattern, options: .regularExpression) != nil ? "sandbox" : "production"
  }

  private func showPipFrames() {
    guard let sprites else { return }
    pip.show(frames: sprites.frames(for: pipState), duration: sprites.duration(for: pipState))
  }

  static func sharedFramesDirectory() -> URL? {
    guard
      let group = Bundle.main.object(forInfoDictionaryKey: "NovaCompanionAppGroup") as? String,
      let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    return container.appendingPathComponent("NovaCompanion", isDirectory: true)
  }
}
