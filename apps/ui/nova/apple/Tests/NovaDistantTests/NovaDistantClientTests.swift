import XCTest
@testable import NovaDistant

/// Stub at the network boundary: the real client, URLSession and JSON decoding run unchanged.
final class StubProtocol: URLProtocol {
    struct Reply { var status: Int; var body: String; var headers: [String: String] = [:] }
    nonisolated(unsafe) static var reply = Reply(status: 200, body: "{}")
    nonisolated(unsafe) static var requests: [URLRequest] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        var recorded = request
        if recorded.httpBody == nil, let stream = request.httpBodyStream {
            stream.open()
            var data = Data()
            var buffer = [UInt8](repeating: 0, count: 4096)
            while stream.hasBytesAvailable {
                let read = stream.read(&buffer, maxLength: buffer.count)
                if read <= 0 { break }
                data.append(buffer, count: read)
            }
            stream.close()
            recorded.httpBody = data
        }
        Self.requests.append(recorded)
        let response = HTTPURLResponse(url: request.url!, statusCode: Self.reply.status, httpVersion: nil, headerFields: Self.reply.headers)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(Self.reply.body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

final class NovaDistantClientTests: XCTestCase {
    private let acces = NovaAcces(urlBase: URL(string: "https://nova.exemple.ts.net:8443/distant/v1/")!, jeton: "jeton-secret", appareil: "a1")

    private func client(acces: NovaAcces?) -> NovaDistantClient {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        return NovaDistantClient(acces: { acces }, session: URLSession(configuration: configuration))
    }

    override func setUp() {
        StubProtocol.requests = []
    }

    func testReadsTheConversationWithTheDeviceToken() async throws {
        StubProtocol.reply = .init(status: 200, body: """
        {"session":"cmx1","titre":"Nova","etat":"repond","messages":[
          {"id":"m1","role":"utilisateur","texte":"Quelle heure ?","a":1765190000000},
          {"id":"m2","role":"nova","texte":"Il est midi.\\n🔊 Midi.","a":1765190005000}
        ]}
        """)
        let conversation = try await client(acces: acces).conversation(attendre: 20)

        let request = try XCTUnwrap(StubProtocol.requests.first)
        XCTAssertEqual(request.httpMethod, "GET")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer jeton-secret")
        XCTAssertEqual(request.url?.absoluteString, "https://nova.exemple.ts.net:8443/distant/v1/conversation?limite=8&attendre=20")
        XCTAssertEqual(conversation.session, "cmx1")
        XCTAssertEqual(conversation.etat, .repond)
        XCTAssertEqual(conversation.messages.map(\.role), [.utilisateur, .nova])
        XCTAssertEqual(conversation.derniereReponse?.parole, "Midi.")
    }

    func testUnknownStateIsReadAsWaitingNotAsAnError() async throws {
        StubProtocol.reply = .init(status: 200, body: #"{"session":"cmx1","etat":"nouveau","messages":[]}"#)
        let conversation = try await client(acces: acces).conversation()
        XCTAssertEqual(conversation.etat, .attend)
    }

    func testSendsTheMessageWithAnIdempotencyId() async throws {
        StubProtocol.reply = .init(status: 202, body: #"{"session":"cmx1","idClient":"c1"}"#)
        try await client(acces: acces).envoyer(texte: "  Bonjour Nova  ", idClient: "c1")

        let request = try XCTUnwrap(StubProtocol.requests.first)
        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertEqual(request.url?.path, "/distant/v1/message")
        let body = try JSONSerialization.jsonObject(with: try XCTUnwrap(request.httpBody)) as? [String: String]
        XCTAssertEqual(body, ["texte": "Bonjour Nova", "idClient": "c1"])
    }

    func testRefusesAnEmptyMessageWithoutCallingNova() async {
        await XCTAssertThrowsErrorAsync(try await client(acces: acces).envoyer(texte: "   ", idClient: "c1")) { error in
            XCTAssertEqual(error as? NovaDistantErreur, .messageVide)
        }
        XCTAssertTrue(StubProtocol.requests.isEmpty)
    }

    func testStartsANewSessionWithTheFirstMessage() async throws {
        StubProtocol.reply = .init(status: 202, body: #"{"releve":"en_cours"}"#)
        try await client(acces: acces).nouvelleSession(premierMessage: "On repart sur le site", idClient: "c2")

        let request = try XCTUnwrap(StubProtocol.requests.first)
        XCTAssertEqual(request.url?.path, "/distant/v1/nouvelle-session")
        let body = try JSONSerialization.jsonObject(with: try XCTUnwrap(request.httpBody)) as? [String: String]
        XCTAssertEqual(body, ["premierMessage": "On repart sur le site", "idClient": "c2"])
    }

    func testWithoutPairingNothingLeavesTheDevice() async {
        await XCTAssertThrowsErrorAsync(try await client(acces: nil).conversation()) { error in
            XCTAssertEqual(error as? NovaDistantErreur, .nonJumele)
        }
        XCTAssertTrue(StubProtocol.requests.isEmpty)
    }

    func testMapsRefusedTokenRateLimitAndConflict() async {
        StubProtocol.reply = .init(status: 401, body: #"{"error":"jeton invalide"}"#)
        await XCTAssertThrowsErrorAsync(try await client(acces: acces).conversation()) { error in
            XCTAssertEqual(error as? NovaDistantErreur, .jetonRefuse)
        }
        StubProtocol.reply = .init(status: 429, body: "{}", headers: ["Retry-After": "30"])
        await XCTAssertThrowsErrorAsync(try await client(acces: acces).conversation()) { error in
            XCTAssertEqual(error as? NovaDistantErreur, .tropDeDemandes(reessayerDans: 30))
        }
        StubProtocol.reply = .init(status: 409, body: #"{"error":"relève en cours"}"#)
        await XCTAssertThrowsErrorAsync(try await client(acces: acces).envoyer(texte: "x", idClient: "c")) { error in
            XCTAssertEqual(error as? NovaDistantErreur, .serveur(statut: 409, message: "relève en cours"))
        }
    }
}

func XCTAssertThrowsErrorAsync<T>(_ expression: @autoclosure () async throws -> T, file: StaticString = #filePath, line: UInt = #line, _ handler: (Error) -> Void) async {
    do {
        _ = try await expression()
        XCTFail("aucune erreur levée", file: file, line: line)
    } catch {
        handler(error)
    }
}
