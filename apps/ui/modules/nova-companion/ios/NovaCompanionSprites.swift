import UIKit

/// The pet spritesheet cut into frames (Codex atlas: one row per animation state).
final class NovaCompanionSprites {
  struct Row {
    let state: String
    let row: Int
    let frames: Int
    let durationsMs: [Double]
  }

  let sourceUri: String
  private let sheet: CGImage
  private let cellWidth: Int
  private let cellHeight: Int
  private let rows: [String: Row]
  private var cache: [String: [UIImage]] = [:]

  init?(uri: String, cellWidth: Int, cellHeight: Int, rows: [Row]) {
    guard let image = Self.loadImage(uri)?.cgImage else { return nil }
    self.sourceUri = uri
    self.sheet = image
    self.cellWidth = cellWidth
    self.cellHeight = cellHeight
    self.rows = Dictionary(rows.map { ($0.state, $0) }, uniquingKeysWith: { first, _ in first })
  }

  /// A file path, a file:// URL, or a base64 data URI (pets that come from the account or a daemon).
  private static func loadImage(_ uri: String) -> UIImage? {
    if uri.hasPrefix("data:"), let comma = uri.firstIndex(of: ",") {
      guard let data = Data(base64Encoded: String(uri[uri.index(after: comma)...])) else { return nil }
      return UIImage(data: data)
    }
    let path = uri.hasPrefix("file://") ? (URL(string: uri)?.path ?? uri) : uri
    return UIImage(contentsOfFile: path)
  }

  func frames(for state: String) -> [UIImage] {
    if let cached = cache[state] { return cached }
    guard let row = rows[state] ?? rows["idle"] else { return [] }
    var result: [UIImage] = []
    for index in 0..<row.frames {
      let rect = CGRect(x: index * cellWidth, y: row.row * cellHeight, width: cellWidth, height: cellHeight)
      if let cropped = sheet.cropping(to: rect) {
        result.append(UIImage(cgImage: cropped))
      }
    }
    cache[state] = result
    return result
  }

  func duration(for state: String) -> TimeInterval {
    guard let row = rows[state] ?? rows["idle"] else { return 1 }
    return max(0.1, row.durationsMs.reduce(0, +) / 1000)
  }

  /// First frame of each state, scaled down, written where the widget extension can read it.
  func exportStillFrames(to directory: URL, states: [String], height: CGFloat) {
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    for state in states {
      guard let frame = frames(for: state).first else { continue }
      let size = CGSize(width: height * CGFloat(cellWidth) / CGFloat(cellHeight), height: height)
      let format = UIGraphicsImageRendererFormat()
      format.scale = 2
      let scaled = UIGraphicsImageRenderer(size: size, format: format).image { _ in
        frame.draw(in: CGRect(origin: .zero, size: size))
      }
      if let data = scaled.pngData() {
        try? data.write(to: directory.appendingPathComponent("\(state).png"), options: .atomic)
      }
    }
  }
}
