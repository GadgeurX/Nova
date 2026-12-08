import XCTest
@testable import NovaDistant

final class NovaJumelageTests: XCTestCase {
    func testReadsTheDeviceCreatedByThePC() throws {
        let json = Data(#"{"id":"montre-1","jeton":"abc","urlBase":"https://nova.exemple.ts.net:8443/distant/v1/","expire":1773000000000}"#.utf8)
        let acces = try NovaAcces.depuisReponseJumelage(json)
        XCTAssertEqual(acces.appareil, "montre-1")
        XCTAssertEqual(acces.jeton, "abc")
        XCTAssertEqual(acces.urlBase.absoluteString, "https://nova.exemple.ts.net:8443/distant/v1/")
    }

    func testRefusesAnythingButHTTPS() {
        let json = Data(#"{"id":"m","jeton":"abc","urlBase":"http://nova.exemple.ts.net:8443/distant/v1/"}"#.utf8)
        XCTAssertThrowsError(try NovaAcces.depuisReponseJumelage(json))
    }

    func testRoundTripsThroughTheWatchConnectivityPayload() throws {
        let acces = NovaAcces(urlBase: URL(string: "https://h.ts.net:8443/distant/v1")!, jeton: "abc", appareil: "m")
        let relu = try XCTUnwrap(NovaAcces(contexteMontre: acces.contexteMontre))
        XCTAssertEqual(relu, acces)
        // The base always ends with a slash so relative routes stay under /distant/v1/.
        XCTAssertEqual(relu.urlBase.absoluteString, "https://h.ts.net:8443/distant/v1/")
    }

    func testIgnoresAnUnrelatedContext() {
        XCTAssertNil(NovaAcces(contexteMontre: ["autre": "chose"]))
    }

    func testSnapshotForTheComplicationRoundTrips() throws {
        let instantane = NovaInstantane(etat: .repond, parole: "Midi.", texte: "Il est midi.", date: Date(timeIntervalSince1970: 1_765_190_000))
        let relu = try XCTUnwrap(NovaInstantane.lire(depuis: instantane.encode()))
        XCTAssertEqual(relu, instantane)
    }
}

final class NovaInstantaneTests: XCTestCase {
    func testOnlyWhatTheWidgetShowsCountsAsAChange() {
        let avant = NovaInstantane(etat: .attend, parole: "Midi.", texte: "Il est midi.", date: Date(timeIntervalSince1970: 1))
        XCTAssertTrue(NovaInstantane(etat: .attend, parole: "Midi.", texte: "Il est midi.", date: Date()).memeAffichage(que: avant))
        XCTAssertFalse(NovaInstantane(etat: .repond, parole: "Midi.", texte: "Il est midi.", date: Date()).memeAffichage(que: avant))
        XCTAssertFalse(avant.memeAffichage(que: nil))
    }
}
