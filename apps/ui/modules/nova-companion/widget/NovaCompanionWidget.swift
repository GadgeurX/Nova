import ActivityKit
import SwiftUI
import UIKit
import WidgetKit

@main
struct NovaCompanionWidgetBundle: WidgetBundle {
  var body: some Widget {
    NovaCompanionLiveActivity()
    // Lock screen widget and control of Nova (nova/apple/Widgets).
    NovaComplication()
    if #available(iOS 18.0, *) {
      NovaControle()
    }
  }
}

/// The pet frame for a state, written by the app into the shared App Group container.
private func petImage(_ state: String) -> UIImage? {
  guard
    let group = Bundle.main.object(forInfoDictionaryKey: "NovaCompanionAppGroup") as? String,
    let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
  else { return nil }
  let url = container.appendingPathComponent("NovaCompanion/\(state).png")
  return UIImage(contentsOfFile: url.path)
}

private struct PetView: View {
  let state: String
  let size: CGFloat

  var body: some View {
    if let image = petImage(state) ?? petImage("idle") {
      Image(uiImage: image)
        .resizable()
        .interpolation(.high)
        .aspectRatio(contentMode: .fit)
        .frame(width: size, height: size)
    } else {
      Image(systemName: "pawprint.fill")
        .font(.system(size: size * 0.6))
        .frame(width: size, height: size)
    }
  }
}

private func stateColor(_ state: String) -> Color {
  switch state {
  case "waiting", "review": return .orange
  case "failed": return .red
  case "running": return .green
  default: return .secondary
  }
}

struct NovaCompanionLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: NovaCompanionAttributes.self) { context in
      HStack(spacing: 12) {
        PetView(state: context.state.state, size: 56)
        VStack(alignment: .leading, spacing: 2) {
          Text(context.state.stateLabel)
            .font(.caption)
            .foregroundColor(stateColor(context.state.state))
          Text(context.state.title)
            .font(.headline)
            .lineLimit(1)
          if !context.state.detail.isEmpty {
            Text(context.state.detail)
              .font(.subheadline)
              .foregroundColor(.secondary)
              .lineLimit(2)
          }
        }
        Spacer(minLength: 0)
      }
      .padding(14)
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          PetView(state: context.state.state, size: 44)
        }
        DynamicIslandExpandedRegion(.center) {
          VStack(alignment: .leading, spacing: 2) {
            Text(context.state.title).font(.headline).lineLimit(1)
            Text(context.state.stateLabel)
              .font(.caption)
              .foregroundColor(stateColor(context.state.state))
          }
        }
        DynamicIslandExpandedRegion(.bottom) {
          if !context.state.detail.isEmpty {
            Text(context.state.detail).font(.subheadline).lineLimit(2)
          }
        }
      } compactLeading: {
        PetView(state: context.state.state, size: 22)
      } compactTrailing: {
        Circle().fill(stateColor(context.state.state)).frame(width: 8, height: 8)
      } minimal: {
        PetView(state: context.state.state, size: 22)
      }
    }
  }
}
