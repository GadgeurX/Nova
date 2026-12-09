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
    /// L'événement d'agenda en cours, mis sur chaque segment (le PC clôt la réunion à sa fin prévue).
    private var agendaEnCours: Evenement.Agenda?
    /// Dictées vers Nova et lectures de la voix de Nova, gardées comme plages de temps : un tour est
    /// jugé sur le moment où il a été dit, même s'il est transcrit plus tard.
    private var plagesDictee = Plages()
    private var plagesNova = Plages()
    private var voixNova: [(Date, String)] = []

    // Adressage : la phrase s'adresse-t-elle à Nova ?
    private var cerveau: Cerveau?
    private let modeleLocal = ModeleLocal()
    private var empreinteRomain: [Float]?
    private var debutsParole: [String: [Date]] = [:]
    private var lignesRecentes: [(date: Date, qui: String, texte: String)] = []
    private var voixAnonymes: [String: String] = [:]
    private var dernierParler = Date.distantPast
    /// Question en doute : Nova a joué le petit son et écoute la phrase suivante de Romain.
    private var doute: DouteEnCours?
    private let sonDoute = SonDoute()
    private var lotAdressage: [[String: Any]] = []
    private(set) var decisionsTest: [[String: Any]] = []
    private var tachesTest: [Task<Void, Never>] = []
    private var chargementModeles: Task<Bool, Never>?
    /// Passages en attente de transcription : les modèles restent tant qu'il en reste.
    private var enFile = 0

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
    private var historique: [(fin: Date, locuteur: String, duree: Double, romain: Bool?, voixNova: Bool)] = []
    private var voixVues: [String: Int] = [:]
    private var finPassagePrecedent: [String: Date] = [:]
    private var paroleContinue: [String: Double] = [:]
    private var statsLatence: [Double] = []
    private var jetes = 0
    private(set) var evenementsTest: [Evenement] = []

    init(mode: Mode) {
        self.mode = mode
        // Le geste manuel (et le réseau où il a été fait) survit à un relancement de l'app.
        if case .service = mode,
           let data = try? Data(contentsOf: Moteur.fichierPolitique),
           let memoire = try? JSONDecoder().decode(PolitiqueEcoute.Memoire.self, from: data) {
            politique = PolitiqueEcoute(memoire: memoire)
            memoirePolitique = memoire
        }
    }

    private static let fichierPolitique = dossierModeles.deletingLastPathComponent().appendingPathComponent("ecoute-politique.json")
    private var memoirePolitique: PolitiqueEcoute.Memoire?

    private func garderPolitique() {
        guard case .service = mode, politique.memoire != memoirePolitique else { return }
        memoirePolitique = politique.memoire
        do {
            try JSONEncoder().encode(politique.memoire).write(to: Moteur.fichierPolitique, options: .atomic)
        } catch {
            journal("mode d'écoute non gardé : \(error.localizedDescription)")
        }
    }

    // MARK: - Démarrage

    func demarrer() async {
        // Le trousseau peut être momentanément illisible (session verrouillée, demande d'accès en
        // attente) : on réessaie toutes les 30 s au lieu de rester inerte jusqu'au prochain lancement.
        // Mode test sans PC (`NOVA_SANS_PC=1`) : ni trousseau, ni envoi ; la chaîne locale seule.
        var sansPC = false
        if case .test = mode { sansPC = ProcessInfo.processInfo.environment["NOVA_SANS_PC"] == "1" }
        var jetonLu = sansPC ? nil : lireJetonTrousseau()
        while jetonLu == nil && !sansPC {
            if case .test = mode { break }
            erreur = "jeton illisible dans le trousseau (service \(serviceTrousseau)), nouvel essai dans 30 s"
            chargement = nil
            publierEtat()
            try? await Task.sleep(nanoseconds: 30 * 1_000_000_000)
            jetonLu = lireJetonTrousseau()
        }
        if jetonLu == nil && !sansPC {
            erreur = "jeton absent du trousseau (service \(serviceTrousseau))"
            publierEtat()
            return
        }
        erreur = nil
        if let jeton = jetonLu {
            // Seul ce binaire peut lire l'élément du trousseau : l'app le reçoit par stdout (jamais
            // par le journal) pour que l'écran « Écoute ambiante » parle au PC sans saisie.
            if case .service = mode { emettre(["type": "jeton", "jeton": jeton]) }
            let cerveau = Cerveau(jeton: jeton)
            self.cerveau = cerveau
            do {
                let dossier = dossierModeles.deletingLastPathComponent()
                expediteur = Expediteur(file: try FileEnvoi(chemin: dossier.appendingPathComponent("ecoute-file.db")), cerveau: cerveau)
            } catch {
                erreur = "file d'attente : \(error.localizedDescription)"
            }
            await lireReglages(cerveau)
        }
        chargement = nil
        publierEtat()
        // Service : les modèles ne sont chargés que pendant l'écoute (`appliquerPolitique`).
        if case .test = mode { _ = await chargerModeles() }
        let (flux, continuation) = AsyncStream<Passage>.makeStream(bufferingPolicy: .bufferingNewest(400))
        filPassages = continuation
        Task { await self.traiterPassages(flux) }
        if case .service = mode, let cerveau {
            Task { await self.boucleReglages(cerveau) }
            Task { await self.boucleEnvoi() }
            Task { await self.boucleAppel() }
            Task { await self.boucleAlimentation() }
            Task { await self.bouclePolitique() }
        }
        await appliquerPolitique()
    }

    private func lireReglages(_ cerveau: Cerveau) async {
        do {
            reglages = try await cerveau.reglages()
            politique.changerReseaux(reglages.wifiEcoute)
            politique.changerRegles(reglages.regles)
            transcripteur?.changerConsigne(reglages.consigneWhisper)
        } catch {
            journal("réglages du PC illisibles : \(error.localizedDescription)")
        }
        do {
            let empreinte = try await cerveau.empreinteRomain()
            if (empreinte == nil) != (empreinteRomain == nil) {
                journal(empreinte == nil ? "empreinte de Romain absente du PC : locuteur incertain" : "empreinte de Romain reçue (\(empreinte!.count) valeurs)")
            }
            empreinteRomain = empreinte
        } catch {
            journal("empreinte de Romain illisible : \(error.localizedDescription)")
        }
    }

    /// Réglages relus toutes les 10 min (empreinte comprise), et dès que leur date de mise à jour
    /// change : une pause posée depuis l'iPhone arrive ainsi en moins d'une minute, le PC n'ayant
    /// aucun moyen de prévenir le Mac. La vérification d'une minute ne lit que cette date.
    private func boucleReglages(_ cerveau: Cerveau) async {
        var derniereLecture = Date()
        var majConnue = try? await cerveau.dateReglages()
        while true {
            try? await Task.sleep(nanoseconds: 60 * 1_000_000_000)
            let maj = try? await cerveau.dateReglages()
            let changes = maj != nil && maj != majConnue
            guard changes || Date().timeIntervalSince(derniereLecture) >= 600 else { continue }
            if let maj { majConnue = maj }
            derniereLecture = Date()
            await lireReglages(cerveau)
            await appliquerPolitique()
            publierEtat()
        }
    }

    private func boucleEnvoi() async {
        while true {
            try? await Task.sleep(nanoseconds: 10 * 1_000_000_000)
            if let expediteur, await expediteur.enAttente > 0 {
                await expediteur.vider()
                publierEtat()
            }
            await envoyerJournalAdressage()
        }
    }

    /// Les décisions partent par lots ; un lot refusé reste en mémoire pour le passage suivant.
    private func envoyerJournalAdressage() async {
        guard !lotAdressage.isEmpty, let cerveau else { return }
        let lot = lotAdressage
        do {
            try await cerveau.envoyerAdressage(lot)
            lotAdressage.removeFirst(min(lot.count, lotAdressage.count))
        } catch {
            journal("journal d'adressage non envoyé (\(lot.count) décisions) : \(error.localizedDescription)")
        }
    }

    /// Modèle choisi : WhisperKit large-v3-turbo sur secteur ; sur batterie, le mode de l'écran
    /// « Écoute ambiante » (`modele_batterie` du PC), « hybride » par défaut (Parakeet v3, bien plus
    /// léger, repris par Whisper quand il sort autre chose que du français). `ecoute.json` peut
    /// nommer un autre modèle WhisperKit (`modele`) et, sans réglage du PC, le mode batterie.
    private func modeleVoulu() -> String {
        if case .test = mode, let force = ProcessInfo.processInfo.environment["NOVA_MODELE"] { return force }
        if surBatterie() {
            let batterie = reglages.modeleBatterie ?? reglagesLocaux.modele_batterie ?? "hybride"
            return batterie == "whisper" ? modeleWhisper : batterie
        }
        return modeleWhisper
    }

    /// Le modèle WhisperKit : celui d'`ecoute.json` s'il en nomme un, sinon large-v3-turbo.
    private var modeleWhisper: String {
        let local = reglagesLocaux.modele ?? ""
        return ["", "hybride", "parakeet", "whisper"].contains(local) ? "large-v3-v20240930_turbo" : local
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
            nouveau = try await TranscripteurHybride(modeleWhisper: modeleWhisper, consigne: reglages.consigneWhisper)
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
            if transcripteur != nil, modeleVoulu() != modeleCharge {
                do { try await choisirTranscripteur() } catch { journal("changement de modèle impossible : \(error.localizedDescription)") }
            }
        }
    }

    // MARK: - Commandes de l'app

    func traiter(_ commande: Commande) async {
        switch commande {
        case .contexte(let ssid, let reunion, let agenda):
            politique.changerSsid(ssid)
            self.reunion = reunion
            self.agendaEnCours = agenda
        case .basculer:
            politique.basculer()
        case .activer(let valeur):
            politique.activer(valeur)
        case .dictee(let active):
            if active { plagesDictee.ouvrir(Date()) } else { plagesDictee.fermer(Date()) }
            plagesDictee.oublierAvant(Date().addingTimeInterval(-600))
            journal(active ? "dictée vers Nova : début" : "dictée vers Nova : fin")
        case .novaParle(let active, let texte):
            if active { plagesNova.ouvrir(Date()) } else { plagesNova.fermer(Date()) }
            plagesNova.oublierAvant(Date().addingTimeInterval(-600))
            if let texte, !texte.isEmpty {
                voixNova.append((Date(), texte))
                ajouterLigne(qui: "Nova", texte: texte)
            }
            voixNova.removeAll { Date().timeIntervalSince($0.0) > 120 }
        case .etat:
            break
        case .relireReglages:
            if let cerveau {
                await lireReglages(cerveau)
                if transcripteur != nil, modeleVoulu() != modeleCharge {
                    do { try await choisirTranscripteur() } catch { journal("changement de modèle impossible : \(error.localizedDescription)") }
                }
            }
        case .quitter:
            await arreterEcoute()
            if let expediteur { await expediteur.vider(force: true) }
            exit(0)
        }
        await appliquerPolitique()
    }

    private func appliquerPolitique() async {
        garderPolitique()
        let doit: Bool
        if case .test = mode { doit = false } else { doit = politique.active }
        if doit && !enEcoute {
            guard await chargerModeles() else { publierEtat(); return }
            // L'écoute a pu être coupée ou démarrée pendant le chargement.
            if politique.active && !enEcoute { await demarrerEcoute() }
        } else if !doit && enEcoute {
            await arreterEcoute()
        }
        dechargerSiInactif()
        publierEtat()
    }

    // MARK: - Modèles

    /// VAD, diarisation et transcription (WhisperKit ou Parakeet) : plusieurs centaines de Mo
    /// gardés seulement pendant l'écoute. Un seul chargement à la fois.
    private func chargerModeles() async -> Bool {
        if vad != nil && locuteurs != nil && transcripteur != nil { return true }
        if let chargementModeles { return await chargementModeles.value }
        let tache = Task { await self.chargerModelesMaintenant() }
        chargementModeles = tache
        let ok = await tache.value
        chargementModeles = nil
        return ok
    }

    private func chargerModelesMaintenant() async -> Bool {
        do {
            if vad == nil {
                chargement = "VAD"
                publierEtat()
                vad = try await VadManager()
            }
            if locuteurs == nil {
                chargement = "locuteurs"
                publierEtat()
                locuteurs = try await Locuteurs()
            }
            try await choisirTranscripteur()
            chargement = nil
            return true
        } catch {
            erreur = "chargement des modèles : \(error.localizedDescription)"
            chargement = nil
            journal(erreur!)
            return false
        }
    }

    /// Écoute coupée (hors wifi déclaré, pause à la main, commande vocale) et dernière parole
    /// transcrite : les modèles sont rendus à la mémoire.
    private func dechargerSiInactif() {
        guard case .service = mode, !enEcoute, !politique.active, enFile == 0, chargementModeles == nil else { return }
        guard vad != nil || locuteurs != nil || transcripteur != nil else { return }
        vad = nil
        locuteurs = nil
        transcripteur = nil
        modeleCharge = nil
        journal("modèles de l'écoute déchargés (écoute coupée)")
    }

    // MARK: - Écoute

    private func nouvelleSession() {
        filSource = "mac-" + String(UUID().uuidString.prefix(8)).lowercased()
        compteur = 0
        historique.removeAll()
        voixVues.removeAll()
        voixAnonymes.removeAll()
        lignesRecentes.removeAll()
        locuteurs?.oublier()
    }

    /// Un démarrage à la fois : deux applications de la politique peuvent attendre le même
    /// chargement des modèles, et une seconde capture remplacerait la première sans l'arrêter.
    private var demarrageEnCours = false

    private func demarrerEcoute() async {
        guard !enEcoute, !demarrageEnCours else { return }
        demarrageEnCours = true
        defer { demarrageEnCours = false }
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
                let avant = segmenteur.enParole
                let passages = await segmenteur.pousser(bloc)
                if !avant && segmenteur.enParole { self.noterDebutParole(source) }
                for passage in passages {
                    self.ajouterPassage(passage)
                }
            }
        }
        return continuation
    }

    /// Ferme une source : la parole en cours part telle quelle.
    private func fermerSource(_ source: String) async {
        fluxEntree.removeValue(forKey: source)?.finish()
        if let segmenteur = segmenteurs.removeValue(forKey: source) {
            for passage in await segmenteur.vider() { ajouterPassage(passage) }
        }
    }

    private func ajouterPassage(_ passage: Passage) {
        guard let filPassages else { return }
        enFile += 1
        switch filPassages.yield(passage) {
        case .enqueued: break
        // Un passage abandonné par le tampon (ou la file fermée) ne sera jamais traité.
        case .dropped, .terminated: enFile = max(0, enFile - 1)
        @unknown default: break
        }
    }

    /// Une parole commence (VAD) : sert à savoir si une phrase a été suivie d'un silence.
    private func noterDebutParole(_ source: String, _ date: Date = Date()) {
        debutsParole[source, default: []].append(date)
        debutsParole[source]!.removeAll { date.timeIntervalSince($0) > 120 }
    }

    /// Pause qui finit, plage horaire qui commence ou finit, appli exclue qui prend ou lâche l'audio.
    private func bouclePolitique() async {
        while true {
            try? await Task.sleep(nanoseconds: 15 * 1_000_000_000)
            let raisonAvant = politique.raison
            politique.heure = Date()
            politique.appliExclueActive = appliExclueActive()
            guard politique.raison != raisonAvant || politique.active != enEcoute else { continue }
            await appliquerPolitique()
            publierEtat()
        }
    }

    private func appliExclueActive() -> String? {
        let exclues = politique.regles.applisExclues
        guard !exclues.isEmpty else { return nil }
        let moi = ProcessInfo.processInfo.processIdentifier
        return listerProcessusAudio()
            .first { $0.pid != moi && ($0.entree || $0.sortie) && exclues.contains($0.bundle) }
            .map { nomAppli($0.pid) ?? $0.bundle }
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
                // Le PC clôt la réunion à cet instant, sans attendre le silence.
                if enEcoute { await expediteur?.ajouter(MarqueurFinAppel(appli: avant.appli, instant: Date(), appareil: nomAppareil)) }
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
            enFile = max(0, enFile - 1)
            dechargerSiInactif()
        }
    }

    func traiterPassage(_ passage: Passage) async {
        guard let transcripteur else { return }

        // Débit continu : passages qui s'enchaînent sans vraie pause.
        let ecart = finPassagePrecedent[passage.source].map { passage.debut.timeIntervalSince($0) } ?? 99
        paroleContinue[passage.source] = (ecart < 1.2 ? (paroleContinue[passage.source] ?? 0) : 0) + passage.duree
        finPassagePrecedent[passage.source] = passage.fin

        var tours = locuteurs?.tours(passage.audio) ?? []
        if tours.isEmpty { tours = [Tour(debut: 0, fin: passage.audio.count, locuteur: "S?")] }
        var evenements: [Evenement] = []
        for (index, tour) in tours.enumerated() {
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
            // Dictée et voix de Nova jugées sur le moment où le tour a été dit.
            let debutTour = passage.debut.addingTimeInterval(Double(tour.debut) / frequence)
            let maintenant = passage.debut.addingTimeInterval(Double(tour.fin) / frequence)
            let surMicro = passage.source == "micro"
            let estDictee = surMicro && plagesDictee.chevauche(debutTour, maintenant, marge: 0.5)
            let pendantNova = surMicro && !estDictee && plagesNova.chevauche(debutTour, maintenant, marge: 0.6)
            let dit = voixNova.filter { Date().timeIntervalSince($0.0) < 120 }.map(\.1).joined(separator: " ")
            if pendantNova && estEchoDeNova(texte, voixNova: dit) {
                jetes += 1
                continue
            }
            let motsDeNova = surMicro && !estDictee && estVoixNovaParRecouvrement(texte, dernierTexteNova: dit)
            let estVoixNova = pendantNova || motsDeNova
            let inventee = estHallucination(texte, duree: duree)
                || (mots(texte).count >= 4 && partDansVoixNova(texte, voixNova: reglages.consigneWhisper) >= 0.8)

            let analyse = sons.analyser(audio[...])
            // Empreinte : pour le PC à partir de 1,5 s (1 s pour une dictée, qui construit celle de
            // Romain) ; pour l'adressage à partir de 1 s dès que celle de Romain est connue.
            let besoinEmpreinte = duree >= 1.5 || (duree >= 1.0 && (estDictee || (empreinteRomain != nil && !estVoixNova)))
                || (doute != nil && empreinteRomain != nil && !estVoixNova)
            let empreinteTour = besoinEmpreinte ? locuteurs?.empreinte(audio[...]) : nil
            let vecteur = duree >= 1.5 || estDictee ? empreinteTour : nil
            let ref = passage.source == "systeme" ? "\(tour.locuteur)-sys" : tour.locuteur
            let voixRomain = passage.source == "systeme" ? nil : empreinteTour.flatMap { e in empreinteRomain.flatMap { cosinus(e, $0) } }
            let romain: Bool? = estDictee ? true : passage.source == "systeme" ? false : voixRomain.map { $0 >= reglages.adressage.voixRomainMin }
            let autreVoix = historique.contains { e in
                maintenant.timeIntervalSince(e.fin) <= reglages.adressage.interlocuteurActifS && !e.voixNova
                    && (e.romain == false || (e.romain == nil && e.locuteur != ref))
            }
            historique.append((maintenant, ref, duree, romain, estVoixNova))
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
            let lieu = politique.ssid.flatMap { reglages.lieux[$0] ?? reglagesLocaux.lieux?[$0] }
            if let ssid = politique.ssid {
                etiquettes.ajouter("wifi", ssid)
                etiquettes.ajouter("lieu", lieu)
            }
            etiquettes.ajouter("appli_appel", appel?.appli)
            etiquettes.ajouter("media_mac", media)
            if reunion != nil { etiquettes.ajouter("calendrier", "reunion") }
            if estDictee { etiquettes.ajouter("dictee", "oui") }
            if pendantNova { etiquettes.ajouter("voix_nova", "pendant") }
            if motsDeNova { etiquettes.ajouter("voix_nova", "mots") }
            for son in analyse.marquants { etiquettes.ajouter("son", son) }
            etiquettes.ajouter("alimentation", surBatterie() ? "batterie" : "secteur")
            if case .test = mode { etiquettes.ajouter("test", "fichier") }

            compteur += 1
            let sourceId = "\(filSource)-\(compteur)"
            var sonsJSON = ["musique": arrondi(analyse.musique), "rires": arrondi(analyse.rires)]
            if analyse.applaudissements > 0.05 { sonsJSON["applaudissements"] = arrondi(analyse.applaudissements) }
            if analyse.foule > 0.05 { sonsJSON["foule"] = arrondi(analyse.foule) }
            var estTest = false
            if case .test = mode { estTest = true }
            evenements.append(Evenement(
                source: passage.source,
                source_id: sourceId,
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
                    alimentation: surBatterie() ? "batterie" : "secteur",
                    agenda: agendaEnCours,
                    lieu: lieu
                ),
                etiquettes: etiquettes.liste,
                meta: .init(dictee: estDictee, modele_stt: transcription.modele, pendant_voix_nova: pendantNova ? true : nil, voix_nova: estVoixNova ? true : nil, duree_transcription_ms: Int(latence * 1000), test: estTest ? true : nil)
            ))

            // Adressage : jamais la voix de Nova, jamais une invention de la transcription ; une
            // dictée est déjà adressée à Nova.
            if !inventee && !estVoixNova {
                let contexte = lignesContexte()
                ajouterLigne(qui: romain == true ? "Romain" : nomAnonyme(ref), texte: texte)
                // Une question est en doute : la première phrase qui suit décide.
                if !estDictee, let d = doute, debutTour > d.finPhrase {
                    doute = nil
                    if debutTour > d.jusqua {
                        journal("doute abandonné (rien dit à temps)")
                    } else if await confirmerDoute(d, reponse: texte, sourceId: sourceId, voixRomain: voixRomain, memeLocuteur: ref == d.ref, duree: duree) {
                        continue
                    }
                }
                if !estDictee {
                    let candidat = Candidat(
                        id: "adr-\(sourceId)", sourceId: sourceId, texte: texte, debut: debutTour, fin: maintenant,
                        source: passage.source, ref: ref, scene: scene.valeur, voixRomain: voixRomain, autreVoix: autreVoix,
                        dernierDuPassage: index == tours.count - 1 && !passage.coupe, contexte: contexte
                    )
                    // Mode test : décisions dans l'ordre du fichier.
                    if case .test = mode { await trancherAdressage(candidat) } else { Task { await self.trancherAdressage(candidat) } }
                }
            }
        }
        guard !evenements.isEmpty else { return }
        if case .test = mode { evenementsTest.append(contentsOf: evenements) }
        await expediteur?.ajouter(evenements)
        publierEtat()
    }

    // MARK: - Adressage

    private struct Candidat {
        let id: String
        let sourceId: String
        let texte: String
        let debut: Date
        let fin: Date
        let source: String
        let ref: String
        let scene: String
        let voixRomain: Double?
        let autreVoix: Bool
        /// Dernier tour de son passage : seul lui peut être suivi d'un silence.
        let dernierDuPassage: Bool
        let contexte: [String]
    }

    private struct DouteEnCours {
        let id: String
        let texte: String
        let ref: String
        let scene: String
        /// Fin de la phrase en doute : seule une phrase commencée après compte.
        let finPhrase: Date
        /// Fin de l'écoute qui suit le petit son.
        let jusqua: Date
    }

    /// Attend la fin du silence qui suit la phrase, demande l'avis du modèle local si les indices
    /// rapides ne tranchent pas, décide, puis agit : la phrase part à Nova (`parler`), ou, dans le
    /// doute (`carte`), Nova joue un petit son et écoute la phrase suivante de Romain.
    private func trancherAdressage(_ c: Candidat) async {
        let r = reglages.adressage
        let echeance = c.fin.addingTimeInterval(r.silenceAttenteMs / 1000)
        if case .service = mode, echeance.timeIntervalSinceNow > 0 {
            try? await Task.sleep(nanoseconds: UInt64(echeance.timeIntervalSinceNow * 1_000_000_000))
        }
        var i = IndicesAdressage()
        i.voixRomain = c.voixRomain
        i.autreVoix = c.autreVoix
        i.forme = formeDemande(c.texte)
        let reprise = (debutsParole[c.source] ?? []).contains { $0 > c.fin && $0 <= echeance }
        i.pause = c.dernierDuPassage && !reprise ? 1 : 0
        let dernierNova = max(plagesNova.derniereFin(maintenant: Date()) ?? .distantPast, dernierParler)
        i.echangeNova = c.debut.timeIntervalSince(dernierNova) <= r.echangeNovaS
        i.scene = c.scene
        i.sourceSysteme = c.source == "systeme"
        i.explicite = estVocatifNova(c.texte)
        if fautAppelerModele(i, r), let avis = await modeleLocal.juger(phrase: c.texte, contexte: c.contexte) {
            i.forme = avis.demande
            i.modeleLocal = avis.pourAssistant
        }
        let resultat = deciderAdressage(i, r)
        let latence = Date().timeIntervalSince(c.fin)
        if resultat.decision != .rien || i.forme > 0 || i.pause > 0 {
            journal("adressage : \(resultat.decision.rawValue) (\(resultat.declencheur.rawValue), score \(arrondi(resultat.score)), \(String(format: "%.2f", latence)) s après la fin de la phrase\(i.modeleLocal == nil ? "" : ", modèle local"), voix Romain \(i.voixRomain.map { String(format: "%.2f", $0) } ?? "inconnue"))")
        }

        switch resultat.decision {
        case .parler:
            envoyerANova(id: c.id, texte: c.texte)
        case .carte:
            var debutEcoute = Date()
            if case .test = mode { debutEcoute = echeance }
            doute = DouteEnCours(id: c.id, texte: c.texte, ref: c.ref, scene: c.scene, finPhrase: c.fin, jusqua: debutEcoute.addingTimeInterval(r.ecouteDouteS))
            if case .service = mode, r.sonDoute { sonDoute.jouer() }
        case .rien:
            break
        }

        guard resultat.decision != .rien || i.forme > 0 || i.pause > 0 else { return }
        let decision: [String: Any] = [
            "id": c.id,
            "le": dateISO(Date()),
            "source_id": c.sourceId,
            "texte": c.texte,
            "decision": resultat.decision.rawValue,
            "score": arrondi(resultat.score),
            "declencheur": resultat.declencheur.rawValue,
            "scene": c.scene,
            "latence_ms": Int(latence * 1000),
            "indices": [
                "voix_romain": i.voixRomain.map(arrondi) as Any? ?? NSNull(),
                "autre_voix": i.autreVoix,
                "forme": arrondi(i.forme),
                "pause": arrondi(i.pause),
                "echange_nova": i.echangeNova,
                "modele_local": i.modeleLocal.map(arrondi) as Any? ?? NSNull(),
            ] as [String: Any],
        ]
        if case .test = mode { decisionsTest.append(decision) } else { lotAdressage.append(decision) }
    }

    private func envoyerANova(id: String, texte: String) {
        dernierParler = Date()
        guard case .service = mode else { return }
        emettre(["type": "adressage", "action": "parler", "id": id, "texte": texte])
    }

    /// La phrase qui suit le petit son : de Romain, et confirmation, reformulation ou demande
    /// adressée (avis du modèle local) ? Alors la question en doute part à Nova et une seconde
    /// décision `parler` (`declencheur: confirmation`) part au journal. Sinon rien.
    private func confirmerDoute(_ d: DouteEnCours, reponse: String, sourceId: String, voixRomain: Double?, memeLocuteur: Bool, duree: Double) async -> Bool {
        let r = reglages.adressage
        let voix = voixRomain.map { String(format: "%.2f", $0) } ?? "inconnue"
        guard estReponseDeRomain(voixRomain: voixRomain, memeLocuteur: memeLocuteur, duree: duree, voixRomainMin: r.voixRomainMin) else {
            journal("doute abandonné (autre voix : voix Romain \(voix), \(memeLocuteur ? "même" : "autre") locuteur, \(String(format: "%.1f", duree)) s)")
            return false
        }
        let jugement = jugerReponseAuDoute(doute: d.texte, reponse: reponse)
        var avisModele: Double?
        switch jugement {
        case .sansRapport:
            journal("doute abandonné (réponse sans rapport)")
            return false
        case .aJugerParLeModele:
            avisModele = await modeleLocal.juger(phrase: reponse, contexte: ["Voix 1 : \(d.texte)"])?.pourAssistant
            guard (avisModele ?? 0) >= 0.6 else {
                journal("doute abandonné (nouvelle demande, pas pour Nova)")
                return false
            }
        case .confirmation, .reformulation:
            break
        }
        let texte = texteConfirme(doute: d.texte, reponse: reponse, jugement: jugement)
        journal("doute confirmé (\(jugement), voix Romain \(voix))")
        envoyerANova(id: "\(d.id)-confirmation", texte: texte)
        let decision: [String: Any] = [
            "id": "\(d.id)-confirmation",
            "le": dateISO(Date()),
            "source_id": sourceId,
            "texte": texte,
            "decision": DecisionAdressage.parler.rawValue,
            "score": 1,
            "declencheur": Declencheur.confirmation.rawValue,
            "scene": d.scene,
            "indices": [
                "doute_id": d.id,
                "voix_romain": voixRomain.map(arrondi) as Any? ?? NSNull(),
                "reponse": "\(jugement)",
                "modele_local": avisModele.map(arrondi) as Any? ?? NSNull(),
            ] as [String: Any],
        ]
        if case .test = mode { decisionsTest.append(decision) } else { lotAdressage.append(decision) }
        return true
    }

    /// Lignes de conversation récentes (10 au plus, 10 minutes au plus), locuteurs anonymisés.
    private func ajouterLigne(qui: String, texte: String) {
        lignesRecentes.append((Date(), qui, texte))
        lignesRecentes.removeAll { Date().timeIntervalSince($0.date) > 600 }
        if lignesRecentes.count > 10 { lignesRecentes.removeFirst(lignesRecentes.count - 10) }
    }

    private func lignesContexte() -> [String] {
        lignesRecentes.filter { Date().timeIntervalSince($0.date) <= 600 }.map { "\($0.qui) : \($0.texte)" }
    }

    private func nomAnonyme(_ ref: String) -> String {
        if let nom = voixAnonymes[ref] { return nom }
        let nom = "Voix \(voixAnonymes.count + 1)"
        voixAnonymes[ref] = nom
        return nom
    }

    func attendreDecisions() async {
        let taches = tachesTest
        tachesTest.removeAll()
        for tache in taches { await tache.value }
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
        for passage in passages { noterDebutParole("micro", passage.debut) }
        for passage in passages { await traiterPassage(passage) }
        await attendreDecisions()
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
            "pause_jusqu_a": politique.regles.pauseJusqua.map(dateISO) as Any,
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
