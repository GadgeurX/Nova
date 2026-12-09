import XCTest
@testable import NovaDistant

/// Stub at the network boundary: the real client, URLSession and JSON decoding run unchanged.
final class StubProtocol: URLProtocol {
    struct Reply { var status: Int; var body: String; var headers: [String: String] = [:]; var echec: URLError.Code? = nil }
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
        if let echec = Self.reply.echec {
            client?.urlProtocol(self, didFailWithError: URLError(echec))
            return
        }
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

    func testSendsTheRecordedVoiceForTranscriptionOnThePC() async throws {
        StubProtocol.reply = .init(status: 202, body: #"{"session":"cmx1","idClient":"v1","texte":"Lance les tests du site"}"#)
        let audio = Data([0x00, 0x01, 0x02, 0x03])
        let texte = try await client(acces: acces).envoyerVocal(audio: audio, idClient: "v1")

        let request = try XCTUnwrap(StubProtocol.requests.first)
        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertEqual(request.url?.path, "/distant/v1/message-vocal")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "audio/mp4")
        XCTAssertEqual(request.value(forHTTPHeaderField: "X-Id-Client"), "v1")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer jeton-secret")
        XCTAssertEqual(request.httpBody, audio)
        XCTAssertEqual(texte, "Lance les tests du site")
    }

    func testSilenceComesBackAsAnEmptyMessage() async {
        StubProtocol.reply = .init(status: 422, body: #"{"error":"rien entendu"}"#)
        await XCTAssertThrowsErrorAsync(try await client(acces: acces).envoyerVocal(audio: Data([1]), idClient: "v2")) { error in
            XCTAssertEqual(error as? NovaDistantErreur, .messageVide)
        }
    }

    func testWithoutPairingNothingLeavesTheDevice() async {
        await XCTAssertThrowsErrorAsync(try await client(acces: nil).conversation()) { error in
            XCTAssertEqual(error as? NovaDistantErreur, .nonJumele)
        }
        XCTAssertTrue(StubProtocol.requests.isEmpty)
    }

    func testNetworkFailureKeepsTheRealCauseAndTheResolvedAddressForTheScreen() async {
        StubProtocol.reply = .init(status: 0, body: "", echec: .timedOut)
        var client = client(acces: acces)
        client.resoudre = { hote in hote == "nova.exemple.ts.net" ? "100.127.72.73" : nil }
        await XCTAssertThrowsErrorAsync(try await client.conversation()) { error in
            XCTAssertEqual(error as? NovaDistantErreur, .reseau(code: URLError.Code.timedOut.rawValue, hote: "nova.exemple.ts.net:8443", ip: "100.127.72.73"))
            let phrase = (error as? NovaDistantErreur)?.phrase ?? ""
            XCTAssertTrue(phrase.contains("-1001"), phrase)
            XCTAssertTrue(phrase.contains("100.127.72.73"), phrase)
        }
    }

    func testResolvesTheHostWithTheSystemResolver() async {
        let ip = await NovaDistantClient.resoudreDNS("localhost")
        XCTAssertTrue(ip == "127.0.0.1" || ip == "::1", ip ?? "nil")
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

final class NovaSessionsClientTests: XCTestCase {
    private let acces = NovaAcces(urlBase: URL(string: "https://nova.exemple.ts.net:8443/distant/v1/")!, jeton: "j", appareil: "a1")

    private func client() -> NovaDistantClient {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubProtocol.self]
        return NovaDistantClient(acces: { [acces] in acces }, session: URLSession(configuration: configuration))
    }

    override func setUp() {
        StubProtocol.requests = []
    }

    func testListsTheActiveSessionsWithMachineAndState() async throws {
        StubProtocol.reply = .init(status: 200, body: """
        {"sessions":[
          {"id":"s1","titre":"Lexium : mise en ligne","machine":"DESKTOP-RNU4KGO","etat":"repond","majA":1765190000000},
          {"id":"s2","titre":null,"machine":"MacBook-Air","etat":"bloquee","majA":1765180000000}
        ]}
        """)
        let sessions = try await client().sessions()
        XCTAssertEqual(StubProtocol.requests.first?.url?.path, "/distant/v1/sessions")
        XCTAssertEqual(sessions.map(\.id), ["s1", "s2"])
        XCTAssertEqual(sessions.map(\.etat), [.repond, .bloquee])
        XCTAssertEqual(sessions[1].titreAffiche, "Session sans titre")
        XCTAssertEqual(sessions[0].machine, "DESKTOP-RNU4KGO")
    }

    func testTargetsAnotherSessionForReadingAndReplying() async throws {
        StubProtocol.reply = .init(status: 200, body: #"{"session":"s 1","etat":"attend","messages":[]}"#)
        _ = try await client().conversation(session: "s 1", attendre: 0)
        StubProtocol.reply = .init(status: 202, body: "{}")
        try await client().envoyer(texte: "Continue", session: "s 1", idClient: "c")
        StubProtocol.reply = .init(status: 202, body: #"{"texte":"Oui"}"#)
        _ = try await client().envoyerVocal(audio: Data([1]), session: "s 1", idClient: "v")

        XCTAssertEqual(StubProtocol.requests.map { $0.url?.path }, [
            "/distant/v1/sessions/s 1",
            "/distant/v1/sessions/s 1/message",
            "/distant/v1/sessions/s 1/message-vocal",
        ])
        XCTAssertEqual(StubProtocol.requests.first?.url?.absoluteString.contains("sessions/s%201?"), true)
    }
}
