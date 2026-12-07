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
