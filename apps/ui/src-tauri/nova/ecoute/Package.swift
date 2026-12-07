// swift-tools-version:5.10
import PackageDescription

let package = Package(
    name: "NovaEcoute",
    platforms: [.macOS("14.2")],
    products: [.executable(name: "nova-ecoute", targets: ["NovaEcoute"])],
    dependencies: [
        .package(url: "https://github.com/argmaxinc/WhisperKit", exact: "1.1.1"),
        .package(url: "https://github.com/FluidInference/FluidAudio", exact: "0.18.5"),
    ],
    targets: [
        .target(name: "NovaEcouteCore"),
        .executableTarget(
            name: "NovaEcoute",
            dependencies: [
                "NovaEcouteCore",
                .product(name: "WhisperKit", package: "WhisperKit"),
                .product(name: "FluidAudio", package: "FluidAudio"),
            ]
        ),
        .testTarget(name: "NovaEcouteCoreTests", dependencies: ["NovaEcouteCore"]),
    ]
)
