import SwiftUI
import WidgetKit

/// Watch widget extension: the watch face complication / Smart Stack card, and the watchOS 26 control.
@main
struct NovaMontreWidgets: WidgetBundle {
    var body: some Widget {
        NovaComplication()
        if #available(watchOS 26.0, *) {
            NovaControle()
        }
    }
}
