import Foundation
#if canImport(ActivityKit)
import ActivityKit

/// Shared by the app (module NovaCompanion) and the widget extension: the plugin copies this exact
/// file into the extension, and ActivityKit matches the two by type name.
@available(iOS 16.1, *)
public struct NovaCompanionAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    /// idle, running, waiting, failed or review.
    public var state: String
    /// Already translated short label for the state.
    public var stateLabel: String
    /// Title of the session concerned.
    public var title: String
    /// What it is doing or waiting for (may be empty).
    public var detail: String

    public init(state: String, stateLabel: String, title: String, detail: String) {
      self.state = state
      self.stateLabel = stateLabel
      self.title = title
      self.detail = detail
    }
  }

  public var petName: String

  public init(petName: String) {
    self.petName = petName
  }
}
#endif
