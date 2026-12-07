import Foundation
import SQLite3

/// File d'attente locale de TEXTE seulement (les événements JSON), rejouée dans l'ordre quand le
/// PC redevient joignable. Le PC dédoublonne sur `source` + `source_id`, donc un rejeu est sûr.
public final class FileEnvoi {
    private var db: OpaquePointer?
    private let verrou = NSLock()

    public init(chemin: URL) throws {
        try FileManager.default.createDirectory(at: chemin.deletingLastPathComponent(), withIntermediateDirectories: true)
        guard sqlite3_open(chemin.path, &db) == SQLITE_OK else {
            throw NSError(domain: "FileEnvoi", code: 1, userInfo: [NSLocalizedDescriptionKey: "ouverture de \(chemin.path) impossible"])
        }
        try executer("PRAGMA journal_mode=WAL")
        try executer("CREATE TABLE IF NOT EXISTS evenements (id INTEGER PRIMARY KEY AUTOINCREMENT, source_id TEXT NOT NULL UNIQUE, json TEXT NOT NULL, ajoute REAL NOT NULL)")
    }

    deinit { sqlite3_close(db) }

    private func executer(_ sql: String) throws {
        var erreur: UnsafeMutablePointer<CChar>?
        if sqlite3_exec(db, sql, nil, nil, &erreur) != SQLITE_OK {
            let message = erreur.map { String(cString: $0) } ?? "?"
            sqlite3_free(erreur)
            throw NSError(domain: "FileEnvoi", code: 2, userInfo: [NSLocalizedDescriptionKey: message])
        }
    }

    public func ajouter(_ elements: [(sourceId: String, json: String)]) throws {
        verrou.lock(); defer { verrou.unlock() }
        try executer("BEGIN")
        var requete: OpaquePointer?
        sqlite3_prepare_v2(db, "INSERT OR IGNORE INTO evenements (source_id, json, ajoute) VALUES (?, ?, ?)", -1, &requete, nil)
        defer { sqlite3_finalize(requete) }
        let transitoire = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        for element in elements {
            sqlite3_reset(requete)
            sqlite3_bind_text(requete, 1, element.sourceId, -1, transitoire)
            sqlite3_bind_text(requete, 2, element.json, -1, transitoire)
            sqlite3_bind_double(requete, 3, Date().timeIntervalSince1970)
            if sqlite3_step(requete) != SQLITE_DONE {
                try? executer("ROLLBACK")
                throw NSError(domain: "FileEnvoi", code: 3, userInfo: [NSLocalizedDescriptionKey: String(cString: sqlite3_errmsg(db))])
            }
        }
        try executer("COMMIT")
    }

    /// Les plus anciens d'abord.
    public func premiers(_ limite: Int) -> [(id: Int64, json: String)] {
        verrou.lock(); defer { verrou.unlock() }
        var requete: OpaquePointer?
        sqlite3_prepare_v2(db, "SELECT id, json FROM evenements ORDER BY id LIMIT ?", -1, &requete, nil)
        defer { sqlite3_finalize(requete) }
        sqlite3_bind_int(requete, 1, Int32(limite))
        var sortie: [(Int64, String)] = []
        while sqlite3_step(requete) == SQLITE_ROW {
            sortie.append((sqlite3_column_int64(requete, 0), String(cString: sqlite3_column_text(requete, 1))))
        }
        return sortie
    }

    public func retirer(_ ids: [Int64]) {
        guard !ids.isEmpty else { return }
        verrou.lock(); defer { verrou.unlock() }
        let liste = ids.map(String.init).joined(separator: ",")
        try? executer("DELETE FROM evenements WHERE id IN (\(liste))")
    }

    public func compte() -> Int {
        verrou.lock(); defer { verrou.unlock() }
        var requete: OpaquePointer?
        sqlite3_prepare_v2(db, "SELECT COUNT(*) FROM evenements", -1, &requete, nil)
        defer { sqlite3_finalize(requete) }
        return sqlite3_step(requete) == SQLITE_ROW ? Int(sqlite3_column_int64(requete, 0)) : 0
    }
}
