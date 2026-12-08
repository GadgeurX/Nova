// swift-tools-version:5.9
// Logique partagée de Nova pour l'Apple Watch, les App Intents de l'iPhone et la complication.
// Les mêmes fichiers sont compilés dans les cibles Xcode (plugin withNovaAppleWatch.js) ;
// ce paquet sert à les tester sur le Mac : `swift test` dans ce dossier.
import PackageDescription

let package = Package(
    name: "NovaDistant",
    platforms: [.macOS(.v13), .iOS(.v16), .watchOS(.v10)],
    products: [.library(name: "NovaDistant", targets: ["NovaDistant"])],
    targets: [
        .target(name: "NovaDistant", path: "Sources/NovaDistant"),
        .testTarget(name: "NovaDistantTests", dependencies: ["NovaDistant"], path: "Tests/NovaDistantTests"),
    ]
)
