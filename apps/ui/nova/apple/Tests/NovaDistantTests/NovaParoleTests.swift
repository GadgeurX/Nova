import XCTest
@testable import NovaDistant

final class NovaParoleTests: XCTestCase {
    func testSeparatesTheSpokenLineFromTheText() {
        let reponse = NovaReponseLue(texte: "Le fichier est créé dans **Documents**.\n🔊 Le fichier est créé.")
        XCTAssertEqual(reponse.parole, "Le fichier est créé.")
        XCTAssertEqual(reponse.texte, "Le fichier est créé dans Documents.")
    }

    func testWithoutSpokenLineKeepsTheWholeText() {
        let reponse = NovaReponseLue(texte: "Il est midi.")
        XCTAssertNil(reponse.parole)
        XCTAssertEqual(reponse.texte, "Il est midi.")
    }

    func testKeepsTheLastSpokenLineWhenSeveral() {
        let reponse = NovaReponseLue(texte: "🔊 Premier.\nSuite.\n🔊 Dernier.")
        XCTAssertEqual(reponse.parole, "Dernier.")
        XCTAssertEqual(reponse.texte, "Suite.")
    }

    func testSimplifiesMarkdownForTheSmallScreen() {
        let reponse = NovaReponseLue(texte: "# Bilan\n- voir [le plan](https://exemple.fr) et `npm test`\n\n\n- *fini*")
        XCTAssertEqual(reponse.texte, "Bilan\n• voir le plan et npm test\n\n• fini")
    }

    func testShortensLongTextOnAWordBoundary() {
        let long = String(repeating: "mot ", count: 200)
        let court = NovaReponseLue(texte: long).court(maximum: 40)
        XCTAssertLessThanOrEqual(court.count, 41)
        XCTAssertTrue(court.hasSuffix("…"))
        XCTAssertFalse(court.dropLast().hasSuffix(" "))
    }

    func testShortTextIsUnchanged() {
        XCTAssertEqual(NovaReponseLue(texte: "Bonjour.").court(maximum: 40), "Bonjour.")
    }
}

final class NovaConversationTests: XCTestCase {
    private func conversation(_ messages: [(NovaConversation.Message.Role, String)], etat: NovaConversation.Etat = .attend) -> NovaConversation {
        NovaConversation(session: "s", titre: nil, etat: etat, messages: messages.enumerated().map { index, message in
            NovaConversation.Message(id: "m\(index)", role: message.0, texte: message.1, a: Double(index))
        })
    }

    func testTheReplyIsTheLastNovaMessageAfterTheLastUserMessage() {
        let lue = conversation([(.nova, "Ancienne"), (.utilisateur, "Question"), (.nova, "Je regarde."), (.nova, "Trouvé.\n🔊 Trouvé.")])
            .reponseAuDernierMessage
        XCTAssertEqual(lue?.parole, "Trouvé.")
    }

    func testNoReplyYetWhileOnlyTheUserSpokeLast() {
        XCTAssertNil(conversation([(.nova, "Ancienne"), (.utilisateur, "Question")], etat: .repond).reponseAuDernierMessage)
    }
}
