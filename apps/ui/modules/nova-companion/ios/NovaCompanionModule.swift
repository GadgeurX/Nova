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

struct NovaCompanionActivityContent: Record {
  @Field var state: String = "idle"
  @Field var stateLabel: String = ""
  @Field var title: String = ""
  @Field var detail: String = ""
  @Field var petName: String = ""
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
    Events("onPipStatus")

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

    /// Starts the Live Activity when there is none, otherwise updates it. Returns an error code or nil.
    AsyncFunction("updateActivity") { (content: NovaCompanionActivityContent) async -> String? in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        return await Self.updateActivity(content)
      }
      #endif
      return "ios-version"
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

  #if canImport(ActivityKit)
  @available(iOS 16.2, *)
  private static func updateActivity(_ content: NovaCompanionActivityContent) async -> String? {
    let state = NovaCompanionAttributes.ContentState(
      state: content.state, stateLabel: content.stateLabel, title: content.title, detail: content.detail
    )
    let activities = Activity<NovaCompanionAttributes>.activities
    if let current = activities.first {
      for extra in activities.dropFirst() { await extra.end(nil, dismissalPolicy: .immediate) }
      if current.content.state != state {
        await current.update(ActivityContent(state: state, staleDate: nil))
      }
      return nil
    }
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return "disabled" }
    do {
      _ = try Activity.request(
        attributes: NovaCompanionAttributes(petName: content.petName),
        content: ActivityContent(state: state, staleDate: nil),
        pushType: nil
      )
      return nil
    } catch {
      return "request-failed: \(error.localizedDescription)"
    }
  }
  #endif
}
