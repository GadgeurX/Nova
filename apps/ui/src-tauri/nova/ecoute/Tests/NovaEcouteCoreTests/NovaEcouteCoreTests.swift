import XCTest
@testable import NovaEcouteCore

final class CommandeVocaleTests: XCTestCase {
    func testReconnaitLesVariantesDeLaCommande() {
        for phrase in ["Nova, arrête d'écouter.", "nova arrête d'écouter s'il te plaît", "No va, arrête de m'écouter", "Bon, Nova stop l'écoute", "Nova, coupe l'écoute"] {
            XCTAssertEqual(detecterCommande(phrase), .arreterEcoute, phrase)
        }
    }

    func testIgnoreLesPhrasesProches() {
        for phrase in ["Il faut arrêter d'écouter la radio", "Nova, arrête la musique", "J'ai écouté Nova hier", ""] {
            XCTAssertNil(detecterCommande(phrase), phrase)
        }
    }
}

final class HallucinationTests: XCTestCase {
    func testReconnaitLesInventionsDeWhisper() {
        XCTAssertTrue(estHallucination("", duree: 3))
        XCTAssertTrue(estHallucination("Sous-titres réalisés par la communauté d'Amara.org", duree: 4))
        XCTAssertTrue(estHallucination("Merci d'avoir regardé !", duree: 2))
        XCTAssertTrue(estHallucination("oui oui oui oui oui oui oui oui oui oui", duree: 5))
        XCTAssertTrue(estHallucination("Une phrase beaucoup trop longue pour la durée de l'audio entendu ici", duree: 0.5))
    }

    func testGardeLaVraieParole() {
        XCTAssertFalse(estHallucination("Je vais chercher le pain et je reviens dans dix minutes.", duree: 3.2))
        XCTAssertFalse(estHallucination("Merci beaucoup pour le repas, c'était très bon.", duree: 3))
    }
}

final class EchoTests: XCTestCase {
    func testEchoDeNova() {
        let dit = "J'ai mis le code à l'écran, la compilation est terminée sans erreur."
        XCTAssertTrue(estEchoDeNova("la compilation est terminée sans erreur", voixNova: dit))
        XCTAssertFalse(estEchoDeNova("tu peux relancer le build sur le PC", voixNova: dit))
    }
}

final class PolitiqueTests: XCTestCase {
    func testActiveSeulementSurLesWifiDeclares() {
        var p = PolitiqueEcoute()
        p.changerReseaux(["WIFI Romain 5GHz"])
        p.changerSsid("Freebox-1E2423")
        XCTAssertFalse(p.active)
        p.changerSsid("WIFI Romain 5GHz")
        XCTAssertTrue(p.active)
        p.changerSsid(nil)
        XCTAssertFalse(p.active)
    }

    func testLaBasculeTientJusquAuChangementDeReseau() {
        var p = PolitiqueEcoute()
        p.changerReseaux(["Maison"])
        p.changerSsid("Maison")
        p.basculer()
        XCTAssertFalse(p.active)
        p.changerSsid("Maison")
        XCTAssertFalse(p.active, "même réseau : la coupure à la main reste")
        p.changerSsid("Ailleurs")
        p.basculer()
        XCTAssertTrue(p.active, "réactivable à la main hors des réseaux déclarés")
        p.changerSsid("Maison")
        XCTAssertEqual(p.mode, .auto)
        XCTAssertTrue(p.active)
    }

    func testLePremierWifiLuNAnnulePasLeGesteManuel() {
        // Au lancement, le wifi n'est pas encore lu : sa première lecture n'est pas un changement.
        var p = PolitiqueEcoute()
        p.changerReseaux(["Maison"])
        p.basculer()
        XCTAssertTrue(p.active)
        p.changerSsid("Bureau")
        XCTAssertTrue(p.active, "le geste manuel l'emporte sur le mode auto")
        // Une lecture vide (wifi coupé ou illisible un instant) n'est pas un changement de réseau.
        p.changerSsid(nil)
        p.changerSsid("Bureau")
        XCTAssertTrue(p.active)
        p.changerSsid("Gare")
        XCTAssertEqual(p.mode, .auto, "nouveau réseau : retour au mode auto")
    }

    func testLeGesteManuelSurvitAuRelancement() {
        var p = PolitiqueEcoute()
        p.changerSsid("Bureau")
        p.basculer()
        var relance = PolitiqueEcoute(memoire: p.memoire)
        relance.changerReseaux(["Maison"])
        XCTAssertTrue(relance.active, "l'écoute reprend seule après une installation ou un lancement")
        relance.changerSsid("Bureau")
        XCTAssertTrue(relance.active)
        relance.changerSsid("Maison")
        XCTAssertEqual(relance.mode, .auto)
    }
}

final class SceneTests: XCTestCase {
    func testPrioritesEtCombinaisons() {
        var i = IndicesScene()
        XCTAssertEqual(classerScene(i).valeur, "vie_courante")

        i.dicteeEnCours = true
        XCTAssertEqual(classerScene(i).valeur, "adresse_nova")
        i.dicteeEnCours = false

        i.appelActif = true
        i.source = "systeme"
        XCTAssertEqual(classerScene(i), Scene(valeur: "appel", confiance: 0.95))
        i = IndicesScene()

        i.musique = 0.7
        i.paroleContinue = 50
        XCTAssertEqual(classerScene(i).valeur, "media")

        i = IndicesScene()
        i.musique = 0.3
        XCTAssertEqual(classerScene(i).valeur, "vie_courante", "un seul indice faible ne suffit pas")

        i = IndicesScene()
        i.reunionCalendrier = true
        i.locuteursRecents = 3
        XCTAssertEqual(classerScene(i).valeur, "reunion")

        i = IndicesScene()
        i.monologue = 180
        XCTAssertEqual(classerScene(i).valeur, "reflexion")

        i.transcriptionInventee = true
        XCTAssertEqual(classerScene(i).valeur, "bruit")
    }
}

final class EvenementTests: XCTestCase {
    func testFormatV1() throws {
        let e = Evenement(
            source: "micro", source_id: "mac-abc-1", fil_source: "abc",
            debut: dateISO(Date(timeIntervalSince1970: 0)), fin: dateISO(Date(timeIntervalSince1970: 1.5)),
            auteur: .init(ref: "S1", vecteur: vecteurBase64([1, -0.5])),
            texte: "bonjour",
            indices: .init(scene: .init(valeur: "vie_courante", confiance: 0.7), appli_appel: nil, reunion_calendrier: nil, sons: ["musique": 0], wifi: "Maison", appareil: "macbook-air"),
            etiquettes: ["scene:vie_courante"],
            meta: .init(dictee: false, modele_stt: "large-v3-turbo")
        )
        let json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(e)) as! [String: Any]
        XCTAssertEqual(json["v"] as? Int, 1)
        XCTAssertEqual(json["debut"] as? String, "1970-01-01T00:00:00.000Z")
        let indices = json["indices"] as! [String: Any]
        XCTAssertTrue(indices.keys.contains("appli_appel"), "null explicite attendu")
        XCTAssertTrue(indices["appli_appel"] is NSNull)
        let auteur = json["auteur"] as! [String: Any]
        XCTAssertEqual(vecteurDepuisBase64(auteur["vecteur"] as! String), [1, -0.5])
    }
}

final class FileEnvoiTests: XCTestCase {
    func testRejeuDansLOrdreSansDoublon() throws {
        let chemin = FileManager.default.temporaryDirectory.appendingPathComponent("file-\(UUID().uuidString).db")
        defer { try? FileManager.default.removeItem(at: chemin) }
        let file = try FileEnvoi(chemin: chemin)
        try file.ajouter([("a", "{\"n\":1}"), ("b", "{\"n\":2}")])
        try file.ajouter([("a", "{\"n\":1}"), ("c", "{\"n\":3}")])
        XCTAssertEqual(file.compte(), 3)
        let lot = file.premiers(2)
        XCTAssertEqual(lot.map(\.json), ["{\"n\":1}", "{\"n\":2}"])
        file.retirer(lot.map(\.id))
        XCTAssertEqual(file.premiers(10).map(\.json), ["{\"n\":3}"])
    }
}

final class LangueTests: XCTestCase {
    func testRepereLeTexteQuiNEstPasDuFrancais() {
        XCTAssertTrue(estProbablementFrancais("D'accord, et tu as pensé à acheter du pain pour demain matin ?"))
        XCTAssertTrue(estProbablementFrancais("Ok."), "trop court pour juger : gardé")
        XCTAssertFalse(estProbablementFrancais("Zackard, and through a spensey a cravel chatter too painful."))
    }
}

final class JournalActionsTests: XCTestCase {
    private func cheminTemporaire() -> URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("journal-\(UUID().uuidString).json")
    }

    func testUneActionNeufEstAExecuterPuisJamaisDeuxFois() throws {
        let chemin = cheminTemporaire()
        let journal = JournalActions(chemin: chemin)
        XCTAssertEqual(journal.decision(pour: "x_1"), .executer)
        try journal.commencer("x_1")
        try journal.terminer("x_1", reponse: #"{"ok":true}"#)
        // Ack perdu : on renvoie la même réponse, sans réexécuter.
        XCTAssertEqual(JournalActions(chemin: chemin).decision(pour: "x_1"), .renvoyer(#"{"ok":true}"#))
        try journal.acquitter("x_1")
        XCTAssertEqual(JournalActions(chemin: chemin).decision(pour: "x_1"), .renvoyer(#"{"ok":true}"#))
    }

    func testUnPlantageAuMilieuDonneUnEchecExplicite() throws {
        let chemin = cheminTemporaire()
        try JournalActions(chemin: chemin).commencer("x_2")
        // Relance après plantage : l'action est peut-être faite, on ne la refait pas.
        guard case .renvoyer(let reponse) = JournalActions(chemin: chemin).decision(pour: "x_2") else {
            return XCTFail("une action commencée ne doit pas être réexécutée")
        }
        let objet = try JSONSerialization.jsonObject(with: Data(reponse.utf8)) as! [String: Any]
        XCTAssertEqual(objet["ok"] as? Bool, false)
        XCTAssertNotNil(objet["erreur"] as? String)
    }

    func testLesVieuxAcquittementsSontOublies() throws {
        let chemin = cheminTemporaire()
        let journal = JournalActions(chemin: chemin)
        try journal.commencer("x_3")
        try journal.terminer("x_3", reponse: #"{"ok":true}"#)
        try journal.acquitter("x_3", le: Date().addingTimeInterval(-40 * 86_400))
        try journal.commencer("x_4")
        XCTAssertEqual(JournalActions(chemin: chemin).decision(pour: "x_3"), .executer)
    }
}

final class NotesHTMLTests: XCTestCase {
    func testLaNouvelleNoteCommenceParLeTitreEnGras() {
        XCTAssertEqual(
            htmlNouvelleNote(titre: "Courses <maison>", contenu: "pain & lait\n\nœufs"),
            "<div><b>Courses &lt;maison&gt;</b></div><div>pain &amp; lait</div><div><br></div><div>œufs</div>"
        )
    }

    func testLAjoutSeMetAuBoutSansToucherLExistant() {
        let corps = "<div><b>Titre</b></div><div>ligne</div>"
        XCTAssertEqual(corpsComplete(corps, ajout: "suite\nfin"), corps + "<div>suite</div><div>fin</div>")
    }

    func testRetirerLAjoutRendLeCorpsDOrigine() {
        let corps = "<div><b>Titre</b></div><div>suite</div><div>ligne</div>"
        let complete = corpsComplete(corps, ajout: "suite")
        XCTAssertEqual(corpsSansAjout(complete, ajout: "suite"), corps)
    }

    func testRetirerReconnaitLesEntitesSansPointVirgule() {
        // Relu tel quel dans Notes (macOS 27) après un `completer_note` de "ajout 1 & co\najout 2".
        let relu = "<div><b>Nova test note</b><br></div>\n<div>ligne 1 &amp &ltdeux&gt</div>\n<div>ajout 1 &amp co</div>\n<div>ajout 2</div>\n"
        XCTAssertEqual(corpsSansAjout(relu, ajout: "ajout 1 & co\najout 2"),
                       "<div><b>Nova test note</b><br></div>\n<div>ligne 1 &amp &ltdeux&gt</div>\n")
    }

    func testRetirerUnAjoutDisparuEchoue() {
        XCTAssertNil(corpsSansAjout("<div><b>Titre</b></div><div>autre</div>", ajout: "suite"))
    }

    func testRetirerToleresLeHTMLRenormaliseParNotes() {
        // Notes réécrit le HTML : retour à la ligne entre blocs, <br> dans les lignes vides.
        let relu = "<div><b>Titre</b></div>\n<div>suite</div>\n<div><br></div>\n<div>fin</div>\n"
        XCTAssertEqual(corpsSansAjout(relu, ajout: "suite\n\nfin"), "<div><b>Titre</b></div>\n")
    }
}

final class DateISOTests: XCTestCase {
    func testDateSeuleEtDateHeure() throws {
        let paris = TimeZone(identifier: "Europe/Paris")!
        let jour = try XCTUnwrap(lireDateISO("2026-12-08", fuseau: paris))
        XCTAssertFalse(jour.avecHeure)
        XCTAssertEqual(jour.composantes.year, 2026)
        XCTAssertEqual(jour.composantes.day, 8)
        XCTAssertNil(jour.composantes.hour)

        let locale = try XCTUnwrap(lireDateISO("2026-12-08T14:30", fuseau: paris))
        XCTAssertTrue(locale.avecHeure)
        XCTAssertEqual(locale.date.timeIntervalSince1970, 1_796_736_600)

        let utc = try XCTUnwrap(lireDateISO("2026-12-08T13:30:00Z", fuseau: paris))
        XCTAssertEqual(utc.date, locale.date)
        let decalee = try XCTUnwrap(lireDateISO("2026-12-08T14:30:00+01:00", fuseau: paris))
        XCTAssertEqual(decalee.date, locale.date)
        XCTAssertNil(lireDateISO("demain", fuseau: paris))
    }
}

final class CalendrierParDefautTests: XCTestCase {
    private typealias C = CalendrierCandidat

    func testPrendLeCalendrierICloudNommeEtJamaisGoogle() {
        let candidats = [C(titre: "Calendrier", source: "Google", modifiable: true),
                         C(titre: "Travail", source: "iCloud", modifiable: true),
                         C(titre: "Calendrier", source: "iCloud", modifiable: true)]
        XCTAssertEqual(choisirParDefautICloud(candidats, noms: ["Calendrier", "Calendar"]), 2)
    }

    func testSinonLePremierICloudModifiable() {
        let candidats = [C(titre: "Anniversaires", source: "iCloud", modifiable: false),
                         C(titre: "Famille", source: "iCloud", modifiable: true),
                         C(titre: "Maison", source: "iCloud", modifiable: true)]
        XCTAssertEqual(choisirParDefautICloud(candidats, noms: ["Calendrier", "Calendar"]), 1)
    }

    func testSansICloudAucunChoix() {
        XCTAssertNil(choisirParDefautICloud([C(titre: "Calendrier", source: "Google", modifiable: true)], noms: ["Calendrier"]))
    }
}

/// Réglages de l'écran « Écoute ambiante » (venus du PC) appliqués par la politique.
final class ReglesEcouteTests: XCTestCase {
    private let paris = TimeZone(identifier: "Europe/Paris")!

    /// Mardi 8 décembre 2026 à l'heure donnée, heure de Paris.
    private func mardi(_ heure: Int, _ minute: Int = 0) -> Date {
        var c = DateComponents(year: 2026, month: 12, day: 8, hour: heure, minute: minute)
        c.timeZone = paris
        return Calendar(identifier: .gregorian).date(from: c)!
    }

    private func maison(_ regles: [String: Any], a heure: Date) -> PolitiqueEcoute {
        var p = PolitiqueEcoute()
        p.fuseau = paris
        p.changerReseaux(["Maison"])
        p.changerSsid("Maison")
        p.changerRegles(ReglesEcoute(json: regles))
        p.heure = heure
        return p
    }

    func testLesReglesSeLisentDuJSONDuPC() {
        let r = ReglesEcoute(json: [
            "ecoute_autorisee": false,
            "pause_jusqu_a": "2026-12-08T10:30:00.000Z",
            "plages": [["jours": [1, 2, 3, 4, 5], "debut": "08:00", "fin": "19:30"]],
            "lieux_exclus": ["Bureau"],
            "applis_exclues": ["com.microsoft.teams2"],
        ])
        XCTAssertFalse(r.autorisee)
        XCTAssertEqual(r.pauseJusqua, lireDateISO("2026-12-08T10:30:00.000Z")?.date)
        XCTAssertEqual(r.plages, [PlageHoraire(jours: [1, 2, 3, 4, 5], debut: 480, fin: 1170)])
        XCTAssertEqual(r.lieuxExclus, ["Bureau"])
        XCTAssertEqual(r.applisExclues, ["com.microsoft.teams2"])
        XCTAssertEqual(ReglesEcoute(json: nil), ReglesEcoute(), "rien du PC : tout est permis")
        XCTAssertTrue(ReglesEcoute(json: ["plages": [["debut": "25:00", "fin": "x"]]]).plages.isEmpty, "plage illisible ignorée")
    }

    func testLaPauseCoupeLAutomatiqueJusquALHeureDite() {
        var p = maison(["pause_jusqu_a": ISO8601DateFormatter().string(from: mardi(11))], a: mardi(10))
        XCTAssertFalse(p.active)
        XCTAssertEqual(p.raison, "en pause jusqu'à 11:00")
        p.heure = mardi(11, 1)
        XCTAssertTrue(p.active, "la pause finit seule")
    }

    func testUneNouvellePauseAnnuleLeGesteManuel() {
        var p = maison([:], a: mardi(10))
        p.activer(true)
        p.changerRegles(ReglesEcoute(json: ["pause_jusqu_a": ISO8601DateFormatter().string(from: mardi(12))]))
        XCTAssertEqual(p.mode, .auto)
        XCTAssertFalse(p.active)
        p.activer(true)
        XCTAssertTrue(p.active, "réactiver à la main passe outre la pause")
        p.changerRegles(ReglesEcoute(json: ["pause_jusqu_a": ISO8601DateFormatter().string(from: mardi(12))]))
        XCTAssertTrue(p.active, "la même pause relue n'annule pas le geste")
    }

    func testHorsDesPlagesHorairesLAutomatiqueSArrete() {
        let semaine: [String: Any] = ["plages": [["jours": [1, 2, 3, 4, 5], "debut": "08:00", "fin": "19:30"]]]
        XCTAssertTrue(maison(semaine, a: mardi(8)).active)
        XCTAssertFalse(maison(semaine, a: mardi(19, 30)).active, "la fin est exclue")
        XCTAssertEqual(maison(semaine, a: mardi(7, 59)).raison, "hors des plages horaires")
        let nuit: [String: Any] = ["plages": [["jours": [2], "debut": "22:00", "fin": "02:00"]]]
        XCTAssertTrue(maison(nuit, a: mardi(23)).active, "une plage peut passer minuit")
        XCTAssertFalse(maison(nuit, a: mardi(1)).active, "mardi 1 h est la suite de lundi soir")
        var p = maison(semaine, a: mardi(21))
        p.activer(true)
        XCTAssertTrue(p.active, "le geste manuel l'emporte sur les plages")
    }

    func testLesInterditsTiennentMemeActiveeALaMain() {
        var p = maison(["ecoute_autorisee": false], a: mardi(10))
        p.activer(true)
        XCTAssertFalse(p.active)
        XCTAssertEqual(p.raison, "écoute désactivée dans les réglages")

        p = maison(["lieux_exclus": ["Maison"]], a: mardi(10))
        p.activer(true)
        XCTAssertFalse(p.active)
        XCTAssertEqual(p.raison, "wifi « Maison » exclu")

        p = maison(["applis_exclues": ["com.microsoft.teams2"]], a: mardi(10))
        p.activer(true)
        p.appliExclueActive = "Teams"
        XCTAssertFalse(p.active)
        XCTAssertEqual(p.raison, "Teams utilise l'audio")
        p.appliExclueActive = nil
        XCTAssertTrue(p.active)
    }
}

final class ResolutionCalendrierTests: XCTestCase {
    private typealias C = CalendrierCandidat
    // Les calendriers réels du Mac de Romain (2026-12-08), plus un « Travail » Google pour l'ambiguïté.
    private let calendriers = [
        C(titre: "R & A 🐻👸🏼", source: "iCloud", modifiable: true, identifiant: "id-ra"),
        C(titre: "Calendar", source: "hub.tail9bf1b2.ts.net:8910", modifiable: true, identifiant: "id-hub"),
        C(titre: "Travail", source: "iCloud", modifiable: true, identifiant: "id-travail"),
        C(titre: "Personnel", source: "iCloud", modifiable: true, identifiant: "id-perso"),
        C(titre: "Travail", source: "Google", modifiable: true, identifiant: "id-travail-g"),
        C(titre: "Anniversaires", source: "Autre", modifiable: false, identifiant: "id-anniv"),
    ]

    func testSansNomLeRepliEstRetA() {
        XCTAssertEqual(resoudreCalendrier(calendriers, demande: nil, repli: repliEvenements), .trouve(0))
        XCTAssertEqual(resoudreCalendrier(calendriers, demande: "  ", repli: repliEvenements), .trouve(0))
    }

    func testTousLesCalendriersSontAtteignablesParNom() {
        XCTAssertEqual(resoudreCalendrier(calendriers, demande: "personnel", repli: repliEvenements), .trouve(3))
        XCTAssertEqual(resoudreCalendrier(calendriers, demande: "Calendar", repli: repliEvenements), .trouve(1))
    }

    func testUnNomPorteParDeuxCalendriersEstAmbigu() {
        XCTAssertEqual(resoudreCalendrier(calendriers, demande: "Travail", repli: repliEvenements), .ambigu([2, 4]))
    }

    func testLaSourceOuLIdentifiantLevelentLAmbiguite() {
        XCTAssertEqual(resoudreCalendrier(calendriers, demande: "Travail (Google)", repli: repliEvenements), .trouve(4))
        XCTAssertEqual(resoudreCalendrier(calendriers, demande: "id-travail", repli: repliEvenements), .trouve(2))
    }

    func testUnCalendrierEnLectureSeuleOuInconnuEstIntrouvable() {
        XCTAssertEqual(resoudreCalendrier(calendriers, demande: "Anniversaires", repli: repliEvenements), .introuvable)
        XCTAssertEqual(resoudreCalendrier(calendriers, demande: "Vacances", repli: repliEvenements), .introuvable)
    }

    func testMarqueurDeFinDAppel() throws {
        let instant = Date(timeIntervalSince1970: 1_796_830_000.25)
        let marqueur = MarqueurFinAppel(appli: "Teams", instant: instant, appareil: "macbook-air")
        let json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(marqueur)) as? [String: Any]
        XCTAssertEqual(json?["source"] as? String, "systeme")
        XCTAssertEqual(json?["source_id"] as? String, "fin-appel-1796830000250")
        XCTAssertEqual(json?["debut"] as? String, dateISO(instant))
        XCTAssertEqual(json?["texte"] as? String, "")
        XCTAssertEqual((json?["meta"] as? [String: Any])?["fin_appel"] as? Bool, true)
        XCTAssertEqual((json?["meta"] as? [String: Any])?["appli_appel"] as? String, "Teams")
        XCTAssertEqual((json?["indices"] as? [String: Any])?["appareil"] as? String, "macbook-air")
    }

    func testAgendaSurLesIndicesSeulementSIlYEnAUn() throws {
        let scene = Evenement.SceneJSON(valeur: "reunion", confiance: 0.9)
        var indices = Evenement.Indices(scene: scene, appli_appel: nil, reunion_calendrier: nil, sons: [:], wifi: nil, appareil: "mac")
        var json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(indices)) as? [String: Any]
        XCTAssertNil(json?["agenda"])
        indices.agenda = .init(titre: "Daily Agence", debut: "2026-12-10T08:30:00.000Z", fin: "2026-12-10T08:45:00.000Z")
        json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(indices)) as? [String: Any]
        XCTAssertEqual(json?["agenda"] as? [String: String], ["titre": "Daily Agence", "debut": "2026-12-10T08:30:00.000Z", "fin": "2026-12-10T08:45:00.000Z"])
        XCTAssertNil(json?["lieu"])
        indices.lieu = "bureau Wassa"
        json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(indices)) as? [String: Any]
        XCTAssertEqual(json?["lieu"] as? String, "bureau Wassa")
    }
}
