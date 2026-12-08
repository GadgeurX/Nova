import XCTest
@testable import NovaEcouteCore

/// Calcul de la décision d'adressage sur des jeux d'indices construits à la main.
final class AdressageTests: XCTestCase {
    let reglages = ReglagesAdressage()

    /// Romain seul, une question claire, une pause, contenu pour l'assistant.
    func indicesForts() -> IndicesAdressage {
        var i = IndicesAdressage()
        i.voixRomain = 0.9
        i.forme = 1
        i.pause = 1
        i.modeleLocal = 0.95
        i.scene = "vie_courante"
        return i
    }

    func testQuestionDeRomainSeulDansLaPiecePart() {
        let r = deciderAdressage(indicesForts(), reglages)
        XCTAssertEqual(r.decision, .parler)
        XCTAssertEqual(r.declencheur, .implicite)
        XCTAssertGreaterThanOrEqual(r.score, reglages.seuilParler)
    }

    func testSansEmpreinteAuMieuxUneCarte() {
        var i = indicesForts()
        i.voixRomain = nil
        let r = deciderAdressage(i, reglages)
        XCTAssertEqual(r.decision, .carte)
    }

    func testSansEmpreinteLeDeclencheurExplicitePart() {
        var i = IndicesAdressage()
        i.voixRomain = nil
        i.explicite = true
        XCTAssertEqual(deciderAdressage(i, reglages).decision, .parler)
        XCTAssertEqual(deciderAdressage(i, reglages).declencheur, .explicite)
    }

    func testDeclencheurExpliciteCoupeParLesReglages() {
        var i = IndicesAdressage()
        i.voixRomain = nil
        i.explicite = true
        var r = reglages
        r.declencheurExplicite = false
        XCTAssertNotEqual(deciderAdressage(i, r).decision, .parler)
    }

    func testUneAutreVoixActiveDonneAuPlusUneCarte() {
        var i = indicesForts()
        i.autreVoix = true
        i.echangeNova = true
        XCTAssertNotEqual(deciderAdressage(i, reglages).decision, .parler)
        XCTAssertLessThan(scoreAdressage(i), scoreAdressage(indicesForts()) * 0.5 + 0.001)
    }

    func testUneVoixQuiNestPasRomainNeDonneRien() {
        var i = indicesForts()
        i.voixRomain = 0.1
        XCTAssertEqual(deciderAdressage(i, reglages).decision, .rien)
        // Même avec « Nova » : un doute, jamais la parole.
        i.explicite = true
        XCTAssertEqual(deciderAdressage(i, reglages).decision, .carte)
    }

    func testLeSonSystemeNeParleJamais() {
        var i = indicesForts()
        i.sourceSysteme = true
        XCTAssertEqual(deciderAdressage(i, reglages).decision, .rien)
        i.explicite = true
        XCTAssertEqual(deciderAdressage(i, reglages).decision, .carte)
    }

    func testSceneSensibleAuMieuxUneCarteSaufScoreTresHaut() {
        for scene in ["reunion", "appel", "media"] {
            var i = indicesForts()
            i.scene = scene
            XCTAssertEqual(deciderAdressage(i, reglages).decision, .carte, scene)
            var bas = reglages
            bas.seuilSceneSensible = 0.5
            XCTAssertEqual(deciderAdressage(i, bas).decision, .parler, scene)
        }
        // « Nova » dit par Romain en réunion reste explicite.
        var i = indicesForts()
        i.scene = "reunion"
        i.explicite = true
        XCTAssertEqual(deciderAdressage(i, reglages).decision, .parler)
    }

    func testLaVoixDeNovaNEstJamaisClassee() {
        var i = indicesForts()
        i.voixNova = true
        i.explicite = true
        let r = deciderAdressage(i, reglages)
        XCTAssertEqual(r.decision, .rien)
        XCTAssertEqual(r.score, 0)
    }

    func testUnePhraseSansIndiceNeDonneRien() {
        var i = IndicesAdressage()
        i.voixRomain = 0.9
        i.modeleLocal = 0.1
        XCTAssertEqual(deciderAdressage(i, reglages).decision, .rien)
    }

    func testLEchangeAvecNovaFaitPasserUneSuiteCourte() {
        var i = IndicesAdressage()
        i.voixRomain = 0.9
        i.forme = 0.8
        i.modeleLocal = 0.7
        i.pause = 1
        XCTAssertNotEqual(deciderAdressage(i, reglages).decision, .parler)
        i.echangeNova = true
        XCTAssertEqual(deciderAdressage(i, reglages).decision, .parler)
    }

    func testModeleIndisponibleResteDansLeDoute() {
        var i = indicesForts()
        i.modeleLocal = nil
        XCTAssertEqual(deciderAdressage(i, reglages).decision, .carte)
    }

    func testLeModeleNEstAppeleQueSiLesIndicesRapidesNeTranchentPas() {
        XCTAssertTrue(fautAppelerModele(indicesForts(), reglages))
        var autre = indicesForts()
        autre.autreVoix = true
        XCTAssertFalse(fautAppelerModele(autre, reglages))
        var pasRomain = indicesForts()
        pasRomain.voixRomain = 0.1
        XCTAssertFalse(fautAppelerModele(pasRomain, reglages))
        var systeme = indicesForts()
        systeme.sourceSysteme = true
        XCTAssertFalse(fautAppelerModele(systeme, reglages))
        var explicite = indicesForts()
        explicite.explicite = true
        XCTAssertFalse(fautAppelerModele(explicite, reglages))
        var muet = IndicesAdressage()
        muet.voixRomain = 0.9
        XCTAssertFalse(fautAppelerModele(muet, reglages))
    }

    /// Le modèle garde le serveur de tri éveillé : seulement pour une phrase vraiment candidate.
    func testLeModeleExigeRomainConfirmeUnePauseEtUneFormeProbable() {
        var sansEmpreinte = indicesForts()
        sansEmpreinte.voixRomain = nil
        XCTAssertFalse(fautAppelerModele(sansEmpreinte, reglages))
        var sansPause = indicesForts()
        sansPause.pause = 0
        XCTAssertFalse(fautAppelerModele(sansPause, reglages))
        var formeFaible = indicesForts()
        formeFaible.forme = 0.3
        XCTAssertFalse(fautAppelerModele(formeFaible, reglages))
        var echangeSeul = IndicesAdressage()
        echangeSeul.voixRomain = 0.9
        echangeSeul.echangeNova = true
        XCTAssertFalse(fautAppelerModele(echangeSeul, reglages))
    }

    func testSansModeleUneQuestionDeRomainResteUneCarte() {
        var i = indicesForts()
        i.modeleLocal = nil
        i.voixRomain = nil
        XCTAssertEqual(deciderAdressage(i, reglages).decision, .carte)
        var autre = IndicesAdressage()
        autre.voixRomain = 0.9
        XCTAssertEqual(deciderAdressage(autre, reglages).decision, .rien)
    }

    func testLesReglagesDuPCSontLus() {
        let r = ReglagesAdressage(json: ["seuil_parler": 0.8, "seuil_carte": 0.3, "silence_attente_ms": 900, "declencheur_explicite": false, "inconnu": "x"])
        XCTAssertEqual(r.seuilParler, 0.8)
        XCTAssertEqual(r.seuilCarte, 0.3)
        XCTAssertEqual(r.silenceAttenteMs, 900)
        XCTAssertFalse(r.declencheurExplicite)
        XCTAssertEqual(r.interlocuteurActifS, ReglagesAdressage().interlocuteurActifS)
        XCTAssertEqual(ReglagesAdressage(json: nil), ReglagesAdressage())
    }
}

final class FormeEtVocatifTests: XCTestCase {
    func testVocatifNovaEnDebutOuFinDePhrase() {
        for phrase in ["Nova, tu peux regarder ça ?", "Dis Nova, il est quelle heure", "c'est bon pour demain, Nova ?", "No va, t'es là ?", "Novah ajoute ça"] {
            XCTAssertTrue(estVocatifNova(phrase), phrase)
        }
        for phrase in ["J'ai parlé de Nova à Paul hier soir", "la supernova était visible", ""] {
            XCTAssertFalse(estVocatifNova(phrase), phrase)
        }
    }

    func testFormeDeDemande() {
        XCTAssertEqual(formeDemande("Il fait combien dehors ?"), 1)
        XCTAssertGreaterThanOrEqual(formeDemande("est-ce que j'ai un rendez-vous demain"), 0.8)
        XCTAssertGreaterThanOrEqual(formeDemande("peux-tu noter ça"), 0.8)
        XCTAssertGreaterThanOrEqual(formeDemande("rappelle-moi d'acheter du pain"), 0.7)
        XCTAssertGreaterThanOrEqual(formeDemande("j'aimerais savoir la météo"), 0.7)
        XCTAssertEqual(formeDemande("bon ben voilà, on y est"), 0)
    }

    func testRecouvrementAvecLaVoixDeNova() {
        let dit = "Demain il fera beau avec quinze degrés l'après-midi."
        XCTAssertTrue(estVoixNovaParRecouvrement("il fera beau avec quinze degrés", dernierTexteNova: dit))
        XCTAssertFalse(estVoixNovaParRecouvrement("et après-demain il fera quel temps ?", dernierTexteNova: dit))
        // Trop court pour juger : « beau » seul ne prouve rien.
        XCTAssertFalse(estVoixNovaParRecouvrement("beau", dernierTexteNova: dit))
    }
}

final class CosinusTests: XCTestCase {
    func testCosinus() {
        XCTAssertEqual(cosinus([1, 0], [2, 0])!, 1, accuracy: 1e-9)
        XCTAssertEqual(cosinus([1, 0], [0, 3])!, 0, accuracy: 1e-9)
        XCTAssertNil(cosinus([1, 0], [1, 0, 0]))
        XCTAssertNil(cosinus([0, 0], [1, 0]))
    }
}

final class PlagesTests: XCTestCase {
    func testChevauchementAvecMarge() {
        let t0 = Date(timeIntervalSince1970: 1000)
        var plages = Plages()
        plages.ouvrir(t0)
        XCTAssertTrue(plages.chevauche(t0.addingTimeInterval(5), t0.addingTimeInterval(6), marge: 0.6))
        plages.fermer(t0.addingTimeInterval(10))
        XCTAssertTrue(plages.chevauche(t0.addingTimeInterval(10.5), t0.addingTimeInterval(12), marge: 0.6))
        XCTAssertFalse(plages.chevauche(t0.addingTimeInterval(10.7), t0.addingTimeInterval(12), marge: 0.6))
        XCTAssertFalse(plages.chevauche(t0.addingTimeInterval(-5), t0.addingTimeInterval(-1), marge: 0.6))
        XCTAssertEqual(plages.derniereFin(maintenant: t0.addingTimeInterval(20)), t0.addingTimeInterval(10))
        plages.ouvrir(t0.addingTimeInterval(30))
        XCTAssertEqual(plages.derniereFin(maintenant: t0.addingTimeInterval(31)), t0.addingTimeInterval(31))
    }

    func testOublieLesVieillesPlages() {
        let t0 = Date(timeIntervalSince1970: 1000)
        var plages = Plages()
        plages.ouvrir(t0)
        plages.fermer(t0.addingTimeInterval(1))
        plages.oublierAvant(t0.addingTimeInterval(600))
        XCTAssertFalse(plages.chevauche(t0, t0.addingTimeInterval(1), marge: 0))
    }
}

/// Après le petit son du doute : la phrase suivante de Romain confirme-t-elle la question ?
final class ReponseAuDouteTests: XCTestCase {
    let doute = "Quel temps fera-t-il demain à Paris ?"

    func testAcquiescementsCourts() {
        for reponse in ["oui", "Ouais, vas-y.", "d'accord", "go", "Oui s'il te plaît", "yes please", "ok", "euh oui", "bien sûr", "yeah sure"] {
            XCTAssertEqual(jugerReponseAuDoute(doute: doute, reponse: reponse), .confirmation, reponse)
        }
    }

    func testLeVocatifConfirme() {
        XCTAssertEqual(jugerReponseAuDoute(doute: doute, reponse: "Nova ?"), .confirmation)
        XCTAssertEqual(jugerReponseAuDoute(doute: doute, reponse: "Nova, je voulais dire la météo pour le week-end"), .reformulation)
    }

    func testUneReformulationProcheConfirmeEtPrecise() {
        XCTAssertEqual(jugerReponseAuDoute(doute: doute, reponse: "la météo de demain à Paris"), .reformulation)
    }

    func testUneAutreDemandeEstJugeeParLeModele() {
        XCTAssertEqual(jugerReponseAuDoute(doute: doute, reponse: "tu peux me dire si je dois prendre un parapluie ?"), .aJugerParLeModele)
    }

    func testCeQuiNARienAVoirAbandonne() {
        for reponse in ["non laisse tomber", "Nova non c'est bon", "il fait froid dans cette pièce", "bon je vais me faire un café", "non", "nope"] {
            XCTAssertEqual(jugerReponseAuDoute(doute: doute, reponse: reponse), .sansRapport, reponse)
        }
    }

    func testLeTexteEnvoyeANova() {
        XCTAssertEqual(texteConfirme(doute: doute, reponse: "oui", jugement: .confirmation), doute)
        XCTAssertEqual(texteConfirme(doute: doute, reponse: "la météo de demain à Paris", jugement: .reformulation), "\(doute)\nla météo de demain à Paris")
    }

    func testRomainSurUneReponseCourte() {
        // Tour assez long : l'empreinte décide seule.
        XCTAssertTrue(estReponseDeRomain(voixRomain: 0.7, memeLocuteur: false, duree: 1.5, voixRomainMin: 0.5))
        XCTAssertFalse(estReponseDeRomain(voixRomain: 0.2, memeLocuteur: true, duree: 1.5, voixRomainMin: 0.5))
        // « oui » trop court pour une empreinte fiable : même voix que la question.
        XCTAssertTrue(estReponseDeRomain(voixRomain: 0.3, memeLocuteur: true, duree: 0.5, voixRomainMin: 0.5))
        XCTAssertFalse(estReponseDeRomain(voixRomain: nil, memeLocuteur: false, duree: 0.5, voixRomainMin: 0.5))
        XCTAssertTrue(estReponseDeRomain(voixRomain: nil, memeLocuteur: true, duree: 0.5, voixRomainMin: 0.5))
        // « Oui, vas-y » dure à peine plus d'une seconde : empreinte encore instable, la voix compte.
        XCTAssertTrue(estReponseDeRomain(voixRomain: 0.48, memeLocuteur: true, duree: 1.1, voixRomainMin: 0.5))
        XCTAssertFalse(estReponseDeRomain(voixRomain: 0.2, memeLocuteur: false, duree: 1.1, voixRomainMin: 0.5))
    }

    func testLimiteDAttenteDuModeleLocal() {
        XCTAssertEqual(limiteAttenteModele(dort: true), 15)
        XCTAssertEqual(limiteAttenteModele(dort: false), 8)
        XCTAssertEqual(limiteAttenteModele(dort: nil), 8, "état inconnu : la limite courte")
    }

    func testReglagesDuDoute() {
        XCTAssertEqual(ReglagesAdressage().ecouteDouteS, 5)
        XCTAssertTrue(ReglagesAdressage().sonDoute)
        let r = ReglagesAdressage(json: ["ecoute_doute_s": 8, "son_doute": false])
        XCTAssertEqual(r.ecouteDouteS, 8)
        XCTAssertFalse(r.sonDoute)
    }
}
