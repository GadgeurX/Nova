import Foundation

/// Un événement `v = 1` de l'API du PC (`POST /v1/evenements`). Seul du texte part : jamais d'audio.
public struct Evenement: Codable, Equatable {
    public struct Auteur: Codable, Equatable {
        public var type = "locuteur"
        public var ref: String
        public var vecteur: String?
        public init(ref: String, vecteur: String?) {
            self.ref = ref
            self.vecteur = vecteur
        }
        public func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(type, forKey: .type)
            try c.encode(ref, forKey: .ref)
            try c.encodeIfPresent(vecteur, forKey: .vecteur)
        }
    }

    public struct SceneJSON: Codable, Equatable {
        public var valeur: String
        public var confiance: Double
        public init(valeur: String, confiance: Double) {
            self.valeur = valeur
            self.confiance = confiance
        }
    }

    /// L'événement d'agenda en cours (pas « journée entière ») : le PC clôt la réunion à sa fin prévue.
    public struct Agenda: Codable, Equatable {
        public var titre: String
        public var debut: String
        public var fin: String
        public init(titre: String, debut: String, fin: String) {
            self.titre = titre
            self.debut = debut
            self.fin = fin
        }
    }

    public struct Indices: Codable, Equatable {
        public var scene: SceneJSON
        public var appli_appel: String?
        public var reunion_calendrier: String?
        public var sons: [String: Double]
        public var wifi: String?
        public var appareil: String
        public var alimentation: String?
        public var agenda: Agenda?
        /// Le lieu nommé du wifi (« maison », « bureau Wassa ») : un changement clôt la réunion.
        public var lieu: String?

        public init(scene: SceneJSON, appli_appel: String?, reunion_calendrier: String?, sons: [String: Double], wifi: String?, appareil: String, alimentation: String? = nil, agenda: Agenda? = nil, lieu: String? = nil) {
            self.scene = scene
            self.appli_appel = appli_appel
            self.reunion_calendrier = reunion_calendrier
            self.sons = sons
            self.wifi = wifi
            self.appareil = appareil
            self.alimentation = alimentation
            self.agenda = agenda
            self.lieu = lieu
        }

        public func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encode(scene, forKey: .scene)
            try c.encode(appli_appel, forKey: .appli_appel)
            try c.encode(reunion_calendrier, forKey: .reunion_calendrier)
            try c.encode(sons, forKey: .sons)
            try c.encode(wifi, forKey: .wifi)
            try c.encode(appareil, forKey: .appareil)
            try c.encodeIfPresent(alimentation, forKey: .alimentation)
            try c.encodeIfPresent(agenda, forKey: .agenda)
            try c.encodeIfPresent(lieu, forKey: .lieu)
        }
    }

    public struct Meta: Codable, Equatable {
        public var dictee: Bool
        public var modele_stt: String
        public var pendant_voix_nova: Bool?
        /// La voix de Nova elle-même (pendant sa lecture et 600 ms après, ou phrase faite de ses
        /// mots) : le PC l'ignore.
        public var voix_nova: Bool?
        public var duree_transcription_ms: Int?
        public var test: Bool?

        public init(dictee: Bool, modele_stt: String, pendant_voix_nova: Bool? = nil, voix_nova: Bool? = nil, duree_transcription_ms: Int? = nil, test: Bool? = nil) {
            self.dictee = dictee
            self.modele_stt = modele_stt
            self.pendant_voix_nova = pendant_voix_nova
            self.voix_nova = voix_nova
            self.duree_transcription_ms = duree_transcription_ms
            self.test = test
        }
    }

    public var v = 1
    public var source: String
    public var source_id: String
    public var fil_source: String
    public var debut: String
    public var fin: String
    public var direction = "ambiant"
    public var auteur: Auteur
    public var texte: String
    public var langue = "fr"
    public var indices: Indices
    public var etiquettes: [String]
    public var meta: Meta

    public init(source: String, source_id: String, fil_source: String, debut: String, fin: String, auteur: Auteur, texte: String, indices: Indices, etiquettes: [String], meta: Meta) {
        self.source = source
        self.source_id = source_id
        self.fil_source = fil_source
        self.debut = debut
        self.fin = fin
        self.auteur = auteur
        self.texte = texte
        self.indices = indices
        self.etiquettes = etiquettes
        self.meta = meta
    }
}

/// Fin d'un appel (Teams, FaceTime, téléphone) : le PC clôt la réunion à cet instant. Sans texte,
/// sur le même appareil que les segments du micro, pour tomber dans le même flux.
public struct MarqueurFinAppel: Encodable, Equatable {
    public struct Meta: Encodable, Equatable {
        public var fin_appel = true
        public var appli_appel: String
    }
    public struct Indices: Encodable, Equatable {
        public var appareil: String
    }

    public var v = 1
    public var source = "systeme"
    public var source_id: String
    public var debut: String
    public var texte = ""
    public var meta: Meta
    public var indices: Indices

    public init(appli: String, instant: Date, appareil: String) {
        source_id = "fin-appel-\(Int64((instant.timeIntervalSince1970 * 1000).rounded()))"
        debut = dateISO(instant)
        meta = Meta(appli_appel: appli)
        indices = Indices(appareil: appareil)
    }
}

private let formatDate: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    f.timeZone = TimeZone(identifier: "UTC")
    return f
}()

public func dateISO(_ date: Date) -> String {
    formatDate.string(from: date)
}

/// Vecteur d'empreinte vocale : float32 petit-boutiste, en base64.
public func vecteurBase64(_ vecteur: [Float]) -> String {
    var copie = vecteur.map { $0.bitPattern.littleEndian }
    return Data(bytes: &copie, count: copie.count * MemoryLayout<UInt32>.size).base64EncodedString()
}

public func vecteurDepuisBase64(_ texte: String) -> [Float]? {
    guard let data = Data(base64Encoded: texte), data.count % 4 == 0 else { return nil }
    return data.withUnsafeBytes { brut in
        stride(from: 0, to: data.count, by: 4).map { offset in
            Float(bitPattern: UInt32(littleEndian: brut.loadUnaligned(fromByteOffset: offset, as: UInt32.self)))
        }
    }
}

/// Étiquettes `famille:valeur` dédoublonnées, dans l'ordre d'ajout.
public struct Etiquettes {
    public private(set) var liste: [String] = []
    public init() {}
    public mutating func ajouter(_ famille: String, _ valeur: String?) {
        guard let valeur, !valeur.isEmpty else { return }
        let propre = valeur.lowercased()
            .folding(options: .diacriticInsensitive, locale: nil)
            .replacingOccurrences(of: " ", with: "_")
        let etiquette = "\(famille):\(propre)"
        if !liste.contains(etiquette) { liste.append(etiquette) }
    }
}
