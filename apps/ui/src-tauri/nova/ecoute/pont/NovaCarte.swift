import AppKit

// Nova (Mac) : la carte silencieuse « Vous me parliez ? » de l'écoute ambiante. Un panneau flottant
// qui ne prend jamais le focus et ne fait aucun son, en haut à droite de l'écran. Une seule carte à
// la fois : la suivante remplace la précédente. Les boutons rappellent Rust (`nova_ecoute.rs`).

public typealias RappelCarte = @convention(c) (UnsafePointer<CChar>?, Bool) -> Void

private var rappel: RappelCarte?
private var carte: CarteAdressage?

private final class PanneauCarte: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

private final class CarteAdressage: NSObject {
    let id: String
    let panneau: PanneauCarte

    init(id: String, texte: String) {
        self.id = id
        let largeur: CGFloat = 340
        panneau = PanneauCarte(
            contentRect: NSRect(x: 0, y: 0, width: largeur, height: 120),
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        super.init()
        panneau.isFloatingPanel = true
        panneau.level = .floating
        panneau.hidesOnDeactivate = false
        panneau.isOpaque = false
        panneau.backgroundColor = .clear
        panneau.hasShadow = true
        panneau.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient]
        panneau.isReleasedWhenClosed = false

        let fond = NSVisualEffectView()
        fond.material = .popover
        fond.state = .active
        fond.wantsLayer = true
        fond.layer?.cornerRadius = 14
        fond.layer?.masksToBounds = true

        let titre = NSTextField(labelWithString: "Vous me parliez ?")
        titre.font = .systemFont(ofSize: 13, weight: .semibold)
        titre.textColor = .labelColor

        let phrase = NSTextField(wrappingLabelWithString: "« \(texte) »")
        phrase.font = .systemFont(ofSize: 13)
        phrase.textColor = .secondaryLabelColor
        phrase.maximumNumberOfLines = 4
        phrase.lineBreakMode = .byWordWrapping
        phrase.cell?.truncatesLastVisibleLine = true
        phrase.preferredMaxLayoutWidth = largeur - 32

        let ignorer = NSButton(title: "Ignorer", target: nil, action: nil)
        ignorer.bezelStyle = .rounded
        let repondre = NSButton(title: "Répondre", target: nil, action: nil)
        repondre.bezelStyle = .rounded
        repondre.bezelColor = .controlAccentColor
        let boutons = NSStackView(views: [NSView(), ignorer, repondre])
        boutons.orientation = .horizontal
        boutons.spacing = 8

        let pile = NSStackView(views: [titre, phrase, boutons])
        pile.orientation = .vertical
        pile.alignment = .leading
        pile.spacing = 8
        pile.edgeInsets = NSEdgeInsets(top: 14, left: 16, bottom: 12, right: 16)
        pile.translatesAutoresizingMaskIntoConstraints = false
        boutons.translatesAutoresizingMaskIntoConstraints = false

        fond.addSubview(pile)
        NSLayoutConstraint.activate([
            pile.leadingAnchor.constraint(equalTo: fond.leadingAnchor),
            pile.trailingAnchor.constraint(equalTo: fond.trailingAnchor),
            pile.topAnchor.constraint(equalTo: fond.topAnchor),
            pile.bottomAnchor.constraint(equalTo: fond.bottomAnchor),
            pile.widthAnchor.constraint(equalToConstant: largeur),
            boutons.widthAnchor.constraint(equalTo: pile.widthAnchor, constant: -32),
        ])
        panneau.contentView = fond
        fond.layoutSubtreeIfNeeded()
        let taille = pile.fittingSize

        ignorer.target = self
        ignorer.action = #selector(surIgnorer)
        repondre.target = self
        repondre.action = #selector(surRepondre)

        let ecran = NSScreen.main ?? NSScreen.screens.first
        let zone = ecran?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        panneau.setFrame(NSRect(x: zone.maxX - taille.width - 16, y: zone.maxY - taille.height - 16, width: taille.width, height: taille.height), display: true)
    }

    func montrer() {
        panneau.alphaValue = 0
        panneau.orderFrontRegardless()
        NSAnimationContext.runAnimationGroup { contexte in
            contexte.duration = 0.18
            panneau.animator().alphaValue = 1
        }
    }

    func fermer() {
        let panneau = self.panneau
        NSAnimationContext.runAnimationGroup({ contexte in
            contexte.duration = 0.14
            panneau.animator().alphaValue = 0
        }, completionHandler: {
            panneau.orderOut(nil)
        })
    }

    private func repondre(_ oui: Bool) {
        fermer()
        if carte === self { carte = nil }
        id.withCString { rappel?($0, oui) }
    }

    @objc private func surIgnorer() { repondre(false) }
    @objc private func surRepondre() { repondre(true) }
}

@_cdecl("nova_ecoute_carte_rappel")
public func nova_ecoute_carte_rappel(_ fonction: RappelCarte?) {
    rappel = fonction
}

/// À appeler sur le fil principal.
@_cdecl("nova_ecoute_carte_afficher")
public func nova_ecoute_carte_afficher(_ id: UnsafePointer<CChar>?, _ texte: UnsafePointer<CChar>?) {
    guard let id, let texte else { return }
    carte?.fermer()
    let nouvelle = CarteAdressage(id: String(cString: id), texte: String(cString: texte))
    carte = nouvelle
    nouvelle.montrer()
}
