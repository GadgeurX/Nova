import FluidAudio
import Foundation
import NovaEcouteCore

/// Orchestration de l'écoute : capture micro (et audio système pendant un appel), VAD,
/// diarisation, transcription, scène, puis envoi du texte au PC. Tout l'audio reste en mémoire.
actor Moteur {
    enum Mode { case service, test(fichier: URL) }

    let mode: Mode
    private var politique = PolitiqueEcoute()
    private var reglages = Reglages()
    private let reglagesLocaux = lireReglagesLocaux()
    private var reunion: String?
    private var dictee = false
    private var dicteeFin = Date.distantPast
    private var novaParle = false
    private var novaFin = Date.distantPast
    private var voixNova: [(Date, String)] = []

    private var vad: VadManager?
    private var transcripteur: Transcripteur?
    private var modeleCharge: String?
    private var chargement: String? = "démarrage"
    private var locuteurs: Locuteurs?
    private let sons = Sons()
    private var expediteur: Expediteur?
    private var erreur: String?

    private var capture: CaptureMicro?
    private var tap: TapSysteme?
    private var appel: EtatAppel?
    private var media: String?
    private var segmenteurs: [String: Segmenteur] = [:]
    private var fluxEntree: [String: AsyncStream<[Float]>.Continuation] = [:]
    private var filPassages: AsyncStream<Passage>.Continuation?
    private var enEcoute = false

    private var filSource = ""
    private var compteur = 0
    private var historique: [(fin: Date, locuteur: String, duree: Double)] = []
    private var voixVues: [String: Int] = [:]
    private var finPassagePrecedent: [String: Date] = [:]
    private var paroleContinue: [String: Double] = [:]
    private var statsLatence: [Double] = []
    private var jetes = 0
    private(set) var evenementsTest: [Evenement] = []

    init(mode: Mode) {
        self.mode = mode
    }

    // MARK: - Démarrage

    func demarrer() async {
        // Le trousseau peut être momentanément illisible (session verrouillée, demande d'accès en
        // attente) : on réessaie toutes les 30 s au lieu de rester inerte jusqu'au prochain lancement.
        var jetonLu = lireJetonTrousseau()
        while jetonLu == nil {
            if case .test = mode { break }
            erreur = "jeton illisible dans le trousseau (service \(serviceTrousseau)), nouvel essai dans 30 s"
            chargement = nil
            publierEtat()
            try? await Task.sleep(nanoseconds: 30 * 1_000_000_000)
            jetonLu = lireJetonTrousseau()
        }
        guard let jeton = jetonLu else {
            erreur = "jeton absent du trousseau (service \(serviceTrousseau))"
            publierEtat()
            return
        }
        erreur = nil
        let cerveau = Cerveau(jeton: jeton)
        do {
            let dossier = dossierModeles.deletingLastPathComponent()
            expediteur = Expediteur(file: try FileEnvoi(chemin: dossier.appendingPathComponent("ecoute-file.db")), cerveau: cerveau)
        } catch {
            erreur = "file d'attente : \(error.localizedDescription)"
        }
        await lireReglages(cerveau)
        publierEtat()
        do {
            chargement = "VAD"
            publierEtat()
            vad = try await VadManager()
            chargement = "locuteurs"
            publierEtat()
            locuteurs = try await Locuteurs()
            try await choisirTranscripteur()
            chargement = nil
        } catch {
            erreur = "chargement des modèles : \(error.localizedDescription)"
            chargement = nil
            journal(erreur!)
        }
        let (flux, continuation) = AsyncStream<Passage>.makeStream(bufferingPolicy: .bufferingNewest(400))
        filPassages = continuation
        Task { await self.traiterPassages(flux) }
        if case .service = mode {
            Task { await self.boucleReglages(cerveau) }
            Task { await self.boucleEnvoi() }
            Task { await self.boucleAppel() }
            Task { await self.boucleAlimentation() }
        }
        await appliquerPolitique()
    }

    private func lireReglages(_ cerveau: Cerveau) async {
        do {
            reglages = try await cerveau.reglages()
            politique.changerReseaux(reglages.wifiEcoute)
            transcripteur?.changerConsigne(reglages.consigneWhisper)
        } catch {
            journal("réglages du PC illisibles : \(error.localizedDescription)")
        }
    }

    private func boucleReglages(_ cerveau: Cerveau) async {
        while true {
            try? await Task.sleep(nanoseconds: 600 * 1_000_000_000)
            await lireReglages(cerveau)
            await appliquerPolitique()
        }
    }

    private func boucleEnvoi() async {
        while true {
            try? await Task.sleep(nanoseconds: 10 * 1_000_000_000)
            if let expediteur, await expediteur.enAttente > 0 {
                await expediteur.vider()
                publierEtat()
            }
        }
    }

    /// Modèle choisi : WhisperKit large-v3-turbo sur secteur ; sur batterie, « hybride » (Parakeet v3,
    /// bien plus léger, repris par Whisper quand il sort autre chose que du français).
    /// `ecoute.json` peut imposer un modèle (`parakeet` seul, un nom WhisperKit, `hybride`).
    private func modeleVoulu() -> String {
        if case .test = mode, let force = ProcessInfo.processInfo.environment["NOVA_MODELE"] { return force }
        if surBatterie() {
            return reglagesLocaux.modele_batterie ?? "hybride"
        }
        return reglagesLocaux.modele ?? "large-v3-v20240930_turbo"
    }

    private func choisirTranscripteur() async throws {
        let voulu = modeleVoulu()
        guard voulu != modeleCharge else { return }
        chargement = "modèle \(voulu)"
        publierEtat()
        let nouveau: Transcripteur
        if voulu == "parakeet" {
            nouveau = try await TranscripteurParakeet()
        } else if voulu == "hybride" {
            nouveau = try await TranscripteurHybride(modeleWhisper: reglagesLocaux.modele ?? "large-v3-v20240930_turbo", consigne: reglages.consigneWhisper)
        } else {
            nouveau = try await TranscripteurWhisper(modele: voulu, consigne: reglages.consigneWhisper)
        }
        transcripteur = nouveau
        modeleCharge = voulu
        chargement = nil
        journal("modèle de transcription : \(nouveau.nom)")
        publierEtat()
    }

    private func boucleAlimentation() async {
        while true {
            try? await Task.sleep(nanoseconds: 60 * 1_000_000_000)
            if modeleVoulu() != modeleCharge {
                do { try await choisirTranscripteur() } catch { journal("changement de modèle impossible : \(error.localizedDescription)") }
            }
        }
    }

    // MARK: - Commandes de l'app

    func traiter(_ commande: Commande) async {
        switch commande {
        case .contexte(let ssid, let reunion):
            politique.changerSsid(ssid)
            self.reunion = reunion
        case .basculer:
            politique.basculer()
        case .activer(let valeur):
            politique.activer(valeur)
        case .dictee(let active):
            if dictee && !active { dicteeFin = Date() }
            dictee = active
        case .novaParle(let active, let texte):
            if novaParle && !active { novaFin = Date() }
            novaParle = active
            if let texte, !texte.isEmpty { voixNova.append((Date(), texte)) }
            voixNova.removeAll { Date().timeIntervalSince($0.0) > 120 }
        case .etat:
            break
        case .quitter:
            await arreterEcoute()
            if let expediteur { await expediteur.vider(force: true) }
            exit(0)
        }
        await appliquerPolitique()
    }

    private func appliquerPolitique() async {
        let doit: Bool
        if case .test = mode { doit = false } else { doit = politique.active && transcripteur != nil && vad != nil }
        if doit && !enEcoute {
            await demarrerEcoute()
        } else if !doit && enEcoute {
            await arreterEcoute()
        }
        publierEtat()
    }

    // MARK: - Écoute

    private func nouvelleSession() {
        filSource = "mac-" + String(UUID().uuidString.prefix(8)).lowercased()
        compteur = 0
        historique.removeAll()
        voixVues.removeAll()
        locuteurs?.oublier()
    }

    private func demarrerEcoute() async {
        nouvelleSession()
        guard let flux = await ouvrirSource("micro") else { return }
        let capture = CaptureMicro { echantillons in flux.yield(echantillons) }
        do {
            try capture.demarrer(traitementVocal: appel != nil)
            self.capture = capture
            enEcoute = true
            erreur = nil
            journal("écoute démarrée (\(capture.nomAppareil), session \(filSource))")
        } catch {
            erreur = "micro : \(error.localizedDescription)"
            journal(erreur!)
        }
        if let appel { await ouvrirTap(appel) }
    }

    private func arreterEcoute() async {
        capture?.arreter()
        capture = nil
        tap?.fermer()
        tap = nil
        enEcoute = false
        for source in Array(fluxEntree.keys) { await fermerSource(source) }
        journal("écoute arrêtée")
    }

    /// Ouvre le flux ordonné d'une source : la capture y écrit directement (depuis son fil audio),
    /// un seul consommateur le passe au segmenteur, donc les tampons gardent leur ordre.
    private func ouvrirSource(_ source: String) async -> AsyncStream<[Float]>.Continuation? {
        if let existant = fluxEntree[source] { return existant }
        guard let vad else { return nil }
        let (flux, continuation) = AsyncStream<[Float]>.makeStream(bufferingPolicy: .bufferingNewest(2000))
        fluxEntree[source] = continuation
        let segmenteur = await Segmenteur(vad: vad, source: source)
        segmenteurs[source] = segmenteur
        Task {
            for await bloc in flux {
                for passage in await segmenteur.pousser(bloc) {
                    await self.ajouterPassage(passage)
                }
            }
        }
        return continuation
    }

    /// Ferme une source : la parole en cours part telle quelle.
    private func fermerSource(_ source: String) async {
        fluxEntree.removeValue(forKey: source)?.finish()
        if let segmenteur = segmenteurs.removeValue(forKey: source) {
            for passage in await segmenteur.vider() { filPassages?.yield(passage) }
        }
    }

    private func ajouterPassage(_ passage: Passage) {
        filPassages?.yield(passage)
    }

    private func boucleAppel() async {
        while true {
            try? await Task.sleep(nanoseconds: 2 * 1_000_000_000)
            guard enEcoute || appel != nil else { continue }
            let processus = listerProcessusAudio()
            media = mediaEnLecture(processus)
            let nouveau = appelEnCours(processus)
            guard nouveau != appel else { continue }
            let avant = appel
            appel = nouveau
            tap?.fermer()
            tap = nil
            if let nouveau {
                journal("appel détecté : \(nouveau.appli)")
                if enEcoute { await ouvrirTap(nouveau) }
            } else if let avant {
                journal("fin d'appel : \(avant.appli)")
                await fermerSource("systeme")
            }
            // Traitement vocal (annulation d'écho) seulement pendant un appel.
            if enEcoute, (avant == nil) != (nouveau == nil), let capture {
                try? capture.demarrer(traitementVocal: nouveau != nil)
            }
            publierEtat()
        }
    }

    private func ouvrirTap(_ appel: EtatAppel) async {
        guard !appel.objetsSortie.isEmpty, let flux = await ouvrirSource("systeme") else { return }
        do {
            tap = try TapSysteme(objets: appel.objetsSortie) { echantillons in flux.yield(echantillons) }
            journal("tap audio système ouvert (\(appel.appli))")
        } catch {
            journal(error.localizedDescription)
            erreur = error.localizedDescription
        }
    }

    // MARK: - Traitement

    private func traiterPassages(_ flux: AsyncStream<Passage>) async {
        for await passage in flux {
            await traiterPassage(passage)
        }
    }

    func traiterPassage(_ passage: Passage) async {
        guard let transcripteur else { return }
        let estDictee = passage.source == "micro" && (dictee || Date().timeIntervalSince(dicteeFin) < 1.5)
        let pendantNova = passage.source == "micro" && (novaParle || Date().timeIntervalSince(novaFin) < 1.5)

        // Débit continu : passages qui s'enchaînent sans vraie pause.
        let ecart = finPassagePrecedent[passage.source].map { passage.debut.timeIntervalSince($0) } ?? 99
        paroleContinue[passage.source] = (ecart < 1.2 ? (paroleContinue[passage.source] ?? 0) : 0) + passage.duree
        finPassagePrecedent[passage.source] = passage.fin

        var tours = locuteurs?.tours(passage.audio) ?? []
        if tours.isEmpty { tours = [Tour(debut: 0, fin: passage.audio.count, locuteur: "S?")] }
        var evenements: [Evenement] = []
        for tour in tours {
            let audio = Array(passage.audio[tour.debut..<tour.fin])
            let duree = Double(audio.count) / frequence
            guard duree >= 0.4 else { continue }
            let debutT = Date()
            let transcription: Transcription
            do { transcription = try await transcripteur.transcrire(audio) } catch {
                journal("transcription impossible : \(error.localizedDescription)")
                continue
            }
            let texte = transcription.texte
            let latence = Date().timeIntervalSince(debutT)
            statsLatence.append(latence / max(duree, 0.1))
            if statsLatence.count > 200 { statsLatence.removeFirst(100) }

            if detecterCommande(texte) == .arreterEcoute {
                journal("commande vocale : arrêt de l'écoute")
                politique.activer(false)
                Task { await self.appliquerPolitique() }
                return
            }
            if pendantNova && !estDictee {
                let dit = voixNova.filter { Date().timeIntervalSince($0.0) < 60 }.map(\.1).joined(separator: " ")
                if estEchoDeNova(texte, voixNova: dit) {
                    jetes += 1
                    continue
                }
            }
            let inventee = estHallucination(texte, duree: duree)
                || (mots(texte).count >= 4 && partDansVoixNova(texte, voixNova: reglages.consigneWhisper) >= 0.8)

            let analyse = sons.analyser(audio[...])
            let vecteur = duree >= 1.5 ? locuteurs?.empreinte(audio[...]) : nil
            let ref = passage.source == "systeme" ? "\(tour.locuteur)-sys" : tour.locuteur
            let maintenant = passage.debut.addingTimeInterval(Double(tour.fin) / frequence)
            historique.append((maintenant, ref, duree))
            historique.removeAll { maintenant.timeIntervalSince($0.fin) > 120 }
            voixVues[ref, default: 0] += 1

            var indices = IndicesScene()
            indices.source = passage.source
            indices.dicteeEnCours = estDictee
            indices.appelActif = appel != nil && (tap != nil || passage.source == "systeme")
            indices.reunionCalendrier = reunion != nil
            indices.transcriptionInventee = inventee
            indices.musique = analyse.musique
            indices.rires = analyse.rires
            indices.applaudissements = analyse.applaudissements
            indices.foule = analyse.foule
            indices.sortieMediaMac = media != nil
            indices.paroleContinue = paroleContinue[passage.source] ?? 0
            let recents = Set(historique.map(\.locuteur))
            indices.locuteursRecents = max(1, recents.count)
            indices.voixInconnueAilleurs = (voixVues[ref] ?? 0) <= 1 && indices.paroleContinue > 20
            indices.monologue = recents.count <= 1 ? historique.filter { $0.locuteur == ref }.map(\.duree).reduce(0, +) : 0
            let scene = classerScene(indices)

            var etiquettes = Etiquettes()
            etiquettes.ajouter("scene", scene.valeur)
            etiquettes.ajouter("langue", "fr")
            etiquettes.ajouter("appareil", nomAppareil)
            etiquettes.ajouter("source", passage.source)
            if let ssid = politique.ssid {
                etiquettes.ajouter("wifi", ssid)
                etiquettes.ajouter("lieu", reglages.lieux[ssid] ?? reglagesLocaux.lieux?[ssid])
            }
            etiquettes.ajouter("appli_appel", appel?.appli)
            etiquettes.ajouter("media_mac", media)
            if reunion != nil { etiquettes.ajouter("calendrier", "reunion") }
            if estDictee { etiquettes.ajouter("dictee", "oui") }
            if pendantNova { etiquettes.ajouter("voix_nova", "pendant") }
            for son in analyse.marquants { etiquettes.ajouter("son", son) }
            etiquettes.ajouter("alimentation", surBatterie() ? "batterie" : "secteur")
            if case .test = mode { etiquettes.ajouter("test", "fichier") }

            compteur += 1
            let debutTour = passage.debut.addingTimeInterval(Double(tour.debut) / frequence)
            var sonsJSON = ["musique": arrondi(analyse.musique), "rires": arrondi(analyse.rires)]
            if analyse.applaudissements > 0.05 { sonsJSON["applaudissements"] = arrondi(analyse.applaudissements) }
            if analyse.foule > 0.05 { sonsJSON["foule"] = arrondi(analyse.foule) }
            var estTest = false
            if case .test = mode { estTest = true }
            evenements.append(Evenement(
                source: passage.source,
                source_id: "\(filSource)-\(compteur)",
                fil_source: filSource,
                debut: dateISO(debutTour),
                fin: dateISO(maintenant),
                auteur: .init(ref: ref, vecteur: vecteur.map(vecteurBase64)),
                texte: texte,
                indices: .init(
                    scene: .init(valeur: scene.valeur, confiance: scene.confiance),
                    appli_appel: appel?.appli,
                    reunion_calendrier: reunion,
                    sons: sonsJSON,
                    wifi: politique.ssid,
                    appareil: nomAppareil,
                    alimentation: surBatterie() ? "batterie" : "secteur"
                ),
                etiquettes: etiquettes.liste,
                meta: .init(dictee: estDictee, modele_stt: transcription.modele, pendant_voix_nova: pendantNova ? true : nil, duree_transcription_ms: Int(latence * 1000), test: estTest ? true : nil)
            ))
        }
        guard !evenements.isEmpty else { return }
        if case .test = mode { evenementsTest.append(contentsOf: evenements) }
        await expediteur?.ajouter(evenements)
        publierEtat()
    }

    // MARK: - Mode test

    /// Fait passer un fichier par la même chaîne que le micro, plus vite que le temps réel.
    func jouerFichier(_ url: URL) async throws {
        guard let vad else { throw NSError(domain: "Moteur", code: 1, userInfo: [NSLocalizedDescriptionKey: "VAD non chargé"]) }
        nouvelleSession()
        filSource = "test-" + filSource
        let audio = try lireFichier16k(url)
        let segmenteur = await Segmenteur(vad: vad, source: "micro", origine: Date().addingTimeInterval(-Double(audio.count) / frequence))
        var passages: [Passage] = []
        var i = 0
        while i < audio.count {
            let fin = min(audio.count, i + 1600)
            passages += await segmenteur.pousser(Array(audio[i..<fin]))
            i = fin
        }
        passages += await segmenteur.vider()
        for passage in passages { await traiterPassage(passage) }
    }

    func viderEnvoi() async -> (Bool, String?) {
        guard let expediteur else { return (false, erreur) }
        let ok = await expediteur.vider(force: true)
        return (ok, await expediteur.derniereErreur)
    }

    func latenceMoyenne() -> Double {
        statsLatence.isEmpty ? 0 : statsLatence.reduce(0, +) / Double(statsLatence.count)
    }

    func nomModele() -> String { transcripteur?.nom ?? "?" }

    func erreurCourante() -> String? { erreur }

    // MARK: - État vers l'app

    private func publierEtat() {
        guard case .service = mode else { return }
        let expediteur = self.expediteur
        let etat: [String: Any] = [
            "type": "etat",
            "ecoute": enEcoute,
            "mode": politique.mode.rawValue,
            "raison": politique.raison,
            "ssid": politique.ssid as Any,
            "chargement": chargement as Any,
            "modele": transcripteur?.nom as Any,
            "appel": appel?.appli as Any,
            "erreur": erreur as Any,
            "session": filSource,
            "segments": compteur,
            "echos_jetes": jetes,
            "latence_rtf": arrondi(latenceMoyenne()),
        ]
        Task {
            var complet = etat
            if let expediteur {
                complet["en_attente"] = await expediteur.enAttente
                complet["envoyes"] = await expediteur.envoyes
                complet["erreur_envoi"] = await expediteur.derniereErreur as Any
            }
            emettre(complet)
        }
    }
}

private func arrondi(_ x: Double) -> Double { (x * 100).rounded() / 100 }
