import CoreServices
import EventKit
import Foundation
import NovaEcouteCore

// Exécuteur d'actions : le PC décide des rappels, événements et notes ; le Mac les exécute avec
// les API Apple (EventKit pour les Rappels et l'Agenda, Notes par Apple Events), parce qu'iCloud
// n'offre aucune autre porte. Tourne dans le service `nova-ecoute`, que l'écoute soit coupée ou non.
// Les autorisations sont demandées au premier usage et attribuées à Nova (l'app qui lance ce binaire).

struct Action {
    let id: String
    let type: String
    let params: [String: Any]

    init?(_ objet: [String: Any]) {
        guard let id = objet["id"] as? String, let type = objet["type"] as? String else { return nil }
        self.id = id
        self.type = type
        params = objet["params"] as? [String: Any] ?? [:]
    }
}

struct EchecAction: Error {
    let message: String
    init(_ message: String) { self.message = message }
}

private let dossierNova = dossierModeles.deletingLastPathComponent()

private func json(_ objet: [String: Any]) -> String {
    let data = (try? JSONSerialization.data(withJSONObject: objet, options: [.sortedKeys, .withoutEscapingSlashes])) ?? Data("{}".utf8)
    return String(data: data, encoding: .utf8)!
}

// MARK: - Notes (Apple Events par osascript, JavaScript for Automation)

/// Lance un petit script JXA sur Notes. Les paramètres passent en JSON par argv, le résultat revient
/// en JSON sur stdout : aucun texte de note n'est jamais interpolé dans le script.
private func notes(_ script: String, _ parametres: [String: Any] = [:]) throws -> Any {
    let processus = Process()
    processus.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
    let source = "function run(argv) { const p = JSON.parse(argv[0]); const Notes = Application('Notes'); \(script) }"
    processus.arguments = ["-l", "JavaScript", "-e", source, json(parametres)]
    let sortie = Pipe(), erreurs = Pipe()
    processus.standardOutput = sortie
    processus.standardError = erreurs
    try processus.run()
    let donnees = sortie.fileHandleForReading.readDataToEndOfFile()
    let messages = erreurs.fileHandleForReading.readDataToEndOfFile()
    processus.waitUntilExit()
    guard processus.terminationStatus == 0 else {
        var message = String(data: messages, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if message.contains("-1743") { message = "Nova n'a pas l'autorisation de piloter Notes (Réglages Système > Confidentialité > Automatisation)" }
        throw EchecAction("Notes : \(message.isEmpty ? "erreur \(processus.terminationStatus)" : message)")
    }
    let texte = String(data: donnees, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    return try JSONSerialization.jsonObject(with: Data(texte.utf8), options: [.fragmentsAllowed])
}

/// Autorisation d'automatiser Notes, attribuée à Nova. Sans `demander`, ne montre aucune fenêtre :
/// `noErr` accordée, `errAEEventWouldRequireUserConsent` jamais demandée, `errAEEventNotPermitted`
/// refusée, `procNotFound` Notes fermée. Avec `demander`, bloque jusqu'à la réponse de Romain.
func etatAutomatisationNotes(demander: Bool) -> OSStatus {
    var cible = AEAddressDesc()
    let creation = "com.apple.Notes".withCString { AECreateDesc(typeApplicationBundleID, $0, strlen($0), &cible) }
    guard creation == noErr else { return OSStatus(creation) }
    defer { AEDisposeDesc(&cible) }
    return AEDeterminePermissionToAutomateTarget(&cible, typeWildCard, typeWildCard, demander)
}

private let jxaNote = """
    const n = Notes.notes.byId(p.id);
    let corps;
    try { corps = n.body(); } catch (e) { throw new Error('note introuvable : ' + p.id); }
"""

private func lireCorpsNote(_ id: String) throws -> String {
    let r = try notes(jxaNote + """
        if (n.passwordProtected()) throw new Error('note verrouillée par mot de passe');
        if (n.attachments.length > 0) throw new Error('note avec pièces jointes : réécrire son corps les perdrait, ajout refusé');
        return JSON.stringify(corps);
    """, ["id": id])
    guard let corps = r as? String else { throw EchecAction("Notes : corps illisible") }
    return corps
}

private func ecrireCorpsNote(_ id: String, _ corps: String) throws {
    _ = try notes(jxaNote + "n.body = p.corps; return 'true';", ["id": id, "corps": corps])
}

/// Index en lecture seule de toutes les notes de tous les comptes (sauf la corbeille).
func indexNotes() throws -> [[String: Any]] {
    let r = try notes("""
        const corbeille = ['Recently Deleted', 'Suppressions récentes', 'Supprimées récemment'];
        const vues = new Set(); const out = [];
        function parcourir(compte, dossier) {
            const nom = dossier.name();
            if (corbeille.includes(nom)) return;
            const ns = dossier.notes;
            const ids = ns.id(), titres = ns.name(), dates = ns.modificationDate(), textes = ns.plaintext();
            for (let i = 0; i < ids.length; i++) {
                if (vues.has(ids[i])) continue;
                vues.add(ids[i]);
                out.push({id: ids[i], compte: compte, dossier: nom, titre: titres[i],
                          extrait: (textes[i] || '').slice(0, 500), modifie_le: dates[i].toISOString()});
            }
            for (const sous of dossier.folders()) parcourir(compte, sous);
        }
        for (const a of Notes.accounts()) { const nom = a.name(); for (const d of a.folders()) parcourir(nom, d); }
        return JSON.stringify(out);
    """)
    return r as? [[String: Any]] ?? []
}

// MARK: - Exécution

final class Executeur {
    private let journalActions = JournalActions(chemin: dossierNova.appendingPathComponent("actions-faites.json"))
    private let store = EKEventStore()

    // MARK: Autorisations (premier usage)

    // Une autorisation qui attend un clic ne bloque jamais l'exécuteur : la demande est affichée
    // une fois, l'action est acquittée en échec explicite et les suivantes continuent.
    private var demandesAffichees: Set<String> = []

    private func autoriser(_ type: EKEntityType) throws {
        let statut = EKEventStore.authorizationStatus(for: type)
        if statut == .fullAccess { return }
        let nom = type == .reminder ? "Rappels" : "Calendrier"
        guard statut == .notDetermined else {
            throw EchecAction("autorisation \(nom) refusée à Nova : à accorder dans Réglages Système > Confidentialité > \(nom) (accès complet)")
        }
        if demandesAffichees.insert(nom).inserted {
            let store = self.store
            Task.detached {
                _ = try? await (type == .reminder ? store.requestFullAccessToReminders() : store.requestFullAccessToEvents())
            }
        }
        throw EchecAction("autorisation \(nom) à accorder dans Réglages (demande affichée sur le Mac)")
    }

    private func autoriserNotes() throws {
        var statut = etatAutomatisationNotes(demander: false)
        if statut == OSStatus(procNotFound) {
            // Notes fermée : on l'ouvre en arrière-plan, sans fenêtre, pour pouvoir lire l'autorisation.
            let ouvrir = Process()
            ouvrir.executableURL = URL(fileURLWithPath: "/usr/bin/open")
            ouvrir.arguments = ["-g", "-j", "-b", "com.apple.Notes"]
            try? ouvrir.run()
            ouvrir.waitUntilExit()
            for _ in 0..<20 where statut == OSStatus(procNotFound) {
                Thread.sleep(forTimeInterval: 0.5)
                statut = etatAutomatisationNotes(demander: false)
            }
        }
        switch statut {
        case noErr:
            return
        case OSStatus(errAEEventWouldRequireUserConsent):
            if demandesAffichees.insert("Notes").inserted {
                Thread.detachNewThread { _ = etatAutomatisationNotes(demander: true) }
            }
            throw EchecAction("autorisation Notes à accorder dans Réglages (demande affichée sur le Mac)")
        case OSStatus(errAEEventNotPermitted):
            throw EchecAction("autorisation Notes refusée à Nova : à accorder dans Réglages Système > Confidentialité > Automatisation")
        default:
            throw EchecAction("Notes injoignable (\(statut))")
        }
    }

    private func candidats(_ type: EKEntityType) -> ([EKCalendar], [CalendrierCandidat]) {
        let tous = store.calendars(for: type)
        return (tous, tous.map {
            CalendrierCandidat(titre: $0.title, source: $0.source.title, modifiable: $0.allowsContentModifications, identifiant: $0.calendarIdentifier)
        })
    }

    /// Tous les calendriers (ou listes) modifiables de Romain sont atteignables ; sans nom, le repli
    /// iCloud (« R & A » pour les événements). Un nom ambigu échoue en citant les candidats pour que
    /// le PC demande lequel.
    private func calendrier(_ nom: Any?, type: EKEntityType) throws -> EKCalendar {
        let (tous, liste) = candidats(type)
        let quoi = type == .reminder ? "liste" : "calendrier"
        switch resoudreCalendrier(liste, demande: nom as? String, repli: type == .reminder ? repliRappels : repliEvenements) {
        case .trouve(let i):
            return tous[i]
        case .ambigu(let indices):
            let noms = indices.map { "« \(liste[$0].libelle) »" }.joined(separator: " ou ")
            throw EchecAction("\(quoi) ambigu : \(noms) ; préciser lequel")
        case .introuvable:
            let noms = liste.filter(\.modifiable).map(\.libelle).joined(separator: ", ")
            throw EchecAction("\(quoi) « \(nom as? String ?? "") » introuvable (disponibles : \(noms))")
        case .sansRepli:
            throw EchecAction("aucun\(type == .reminder ? "e liste" : " calendrier") iCloud modifiable sur ce Mac")
        }
    }

    private func texte(_ p: [String: Any], _ cle: String) throws -> String {
        guard let v = (p[cle] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !v.isEmpty else {
            throw EchecAction("paramètre « \(cle) » manquant")
        }
        return v
    }

    private func date(_ p: [String: Any], _ cle: String) throws -> DateISO? {
        guard let brut = p[cle], !(brut is NSNull) else { return nil }
        guard let t = brut as? String, let d = lireDateISO(t) else { throw EchecAction("date « \(cle) » illisible : \(brut)") }
        return d
    }

    private func element<T: EKCalendarItem>(_ p: [String: Any], _: T.Type) throws -> T {
        let id = try texte(p, "identifiant")
        guard let item = store.calendarItem(withIdentifier: id) as? T else { throw EchecAction("introuvable : \(id)") }
        return item
    }

    /// Exécute une action ; rend le `resultat` envoyé au PC.
    func executer(_ action: Action) async throws -> [String: Any] {
        let p = action.params
        switch action.type {
        case "creer_rappel":
            try autoriser(.reminder)
            let rappel = EKReminder(eventStore: store)
            rappel.title = try texte(p, "titre")
            rappel.notes = p["notes"] as? String
            rappel.calendar = try calendrier(p["liste"], type: .reminder)
            if let echeance = try date(p, "echeance") {
                rappel.dueDateComponents = echeance.composantes
                if echeance.avecHeure { rappel.addAlarm(EKAlarm(absoluteDate: echeance.date)) }
            }
            try store.save(rappel, commit: true)
            return ["identifiant": rappel.calendarItemIdentifier, "liste": rappel.calendar.title, "source": rappel.calendar.source.title]

        case "clore_rappel":
            try autoriser(.reminder)
            let rappel = try element(p, EKReminder.self)
            rappel.isCompleted = true
            try store.save(rappel, commit: true)
            return [:]

        case "supprimer_rappel":
            try autoriser(.reminder)
            try store.remove(try element(p, EKReminder.self), commit: true)
            return [:]

        case "creer_evenement":
            try autoriser(.event)
            guard let debut = try date(p, "debut") else { throw EchecAction("paramètre « debut » manquant") }
            let evenement = EKEvent(eventStore: store)
            evenement.title = try texte(p, "titre")
            evenement.notes = p["notes"] as? String
            evenement.calendar = try calendrier(p["calendrier"], type: .event)
            let journee = (p["journee"] as? Bool ?? false) || !debut.avecHeure
            let fin = try date(p, "fin")
            if journee {
                let jour = Calendar.current.startOfDay(for: debut.date)
                evenement.isAllDay = true
                evenement.startDate = jour
                evenement.endDate = fin.map { Calendar.current.startOfDay(for: $0.date) } ?? jour
            } else {
                evenement.startDate = debut.date
                evenement.endDate = fin?.date ?? debut.date.addingTimeInterval(3600)
            }
            guard evenement.endDate >= evenement.startDate else { throw EchecAction("fin avant le début") }
            try store.save(evenement, span: .thisEvent, commit: true)
            return ["identifiant": evenement.calendarItemIdentifier, "calendrier": evenement.calendar.title, "source": evenement.calendar.source.title]

        case "supprimer_evenement":
            try autoriser(.event)
            try store.remove(try element(p, EKEvent.self), span: .thisEvent, commit: true)
            return [:]

        case "creer_note":
            try autoriserNotes()
            let html = htmlNouvelleNote(titre: try texte(p, "titre"), contenu: p["contenu"] as? String ?? "")
            let r = try notes("""
                const comptes = Notes.accounts.whose({name: p.compte})();
                if (!comptes.length) throw new Error('compte Notes introuvable : ' + p.compte);
                const compte = comptes[0];
                let dossiers = compte.folders.whose({name: p.dossier})();
                const dossier = dossiers.length ? dossiers[0] : Notes.make({new: 'folder', at: compte, withProperties: {name: p.dossier}});
                const note = Notes.make({new: 'note', at: dossier, withProperties: {body: p.html}});
                return JSON.stringify({identifiant: note.id(), dossier: dossier.name(), compte: compte.name()});
            """, ["compte": p["compte"] as? String ?? "iCloud", "dossier": p["dossier"] as? String ?? "Nova", "html": html])
            return r as? [String: Any] ?? [:]

        case "completer_note":
            try autoriserNotes()
            let id = try texte(p, "identifiant")
            let ajout = try texte(p, "ajout")
            try ecrireCorpsNote(id, corpsComplete(try lireCorpsNote(id), ajout: ajout))
            return ["ok": true]

        case "retirer_ajout":
            try autoriserNotes()
            let id = try texte(p, "identifiant")
            let ajout = try texte(p, "ajout")
            guard let corps = corpsSansAjout(try lireCorpsNote(id), ajout: ajout) else {
                throw EchecAction("l'ajout n'est plus dans la note (modifié ou déjà retiré) : rien n'a été touché")
            }
            try ecrireCorpsNote(id, corps)
            return ["ok": true]

        case "supprimer_note":
            try autoriserNotes()
            _ = try notes(jxaNote + "Notes.delete(n); return 'true';", ["id": try texte(p, "identifiant")])
            return [:]

        default:
            throw EchecAction("type d'action inconnu : \(action.type)")
        }
    }

    /// Exécute au plus une fois (journal local) et rend la réponse JSON à envoyer au PC.
    func traiter(_ action: Action) async -> String {
        if case .renvoyer(let reponse) = journalActions.decision(pour: action.id) { return reponse }
        do {
            try journalActions.commencer(action.id)
        } catch {
            // Sans journal, impossible de garantir « une seule fois » : on n'exécute pas.
            return json(["ok": false, "erreur": "journal local inscriptible impossible : \(error.localizedDescription)"])
        }
        let reponse: String
        do {
            reponse = json(["ok": true, "resultat": try await executer(action)])
            journal("action \(action.id) (\(action.type)) faite")
        } catch {
            let message = (error as? EchecAction)?.message ?? error.localizedDescription
            reponse = json(["ok": false, "erreur": message])
            journal("action \(action.id) (\(action.type)) en échec : \(message)")
        }
        do { try journalActions.terminer(action.id, reponse: reponse) } catch {
            journal("journal des actions : écriture impossible : \(error.localizedDescription)")
        }
        return reponse
    }

    func acquittee(_ id: String) {
        do { try journalActions.acquitter(id) } catch {
            journal("journal des actions : écriture impossible : \(error.localizedDescription)")
        }
    }

    // MARK: - Boucle du service

    private var cerveau: Cerveau?
    private var dernierIndex = Date.distantPast
    private var routesAbsentes: Set<String> = []

    /// Toutes les 30 s : actions du PC (et fichier de test local) ; toutes les heures : index des notes.
    func boucle() async {
        while true {
            #if NOVA_TEST_FICHIER
            await testLocal()
            #endif
            if cerveau == nil, let jeton = lireJetonTrousseau() { cerveau = Cerveau(jeton: jeton) }
            if let cerveau {
                await tirerActions(cerveau)
                if Date().timeIntervalSince(dernierIndex) >= 3600 {
                    await envoyerCalendriers(cerveau)
                    await envoyerIndex(cerveau)
                }
            }
            try? await Task.sleep(nanoseconds: 30 * 1_000_000_000)
        }
    }

    /// Un 404 veut dire que le PC ne sert pas encore la route : on le note une fois et on continue.
    private func signaler(_ route: String, _ error: Error) {
        let code = (error as NSError).code
        if code == 404 {
            if routesAbsentes.insert(route).inserted { journal("PC : \(route) pas encore servie (404), nouvel essai plus tard") }
        } else {
            journal("PC : \(route) : \(error.localizedDescription)")
        }
    }

    private func tirerActions(_ cerveau: Cerveau) async {
        let actions: [Action]
        do {
            actions = try await cerveau.actionsMac().compactMap(Action.init)
            routesAbsentes.remove("actions")
        } catch {
            return signaler("actions", error)
        }
        for action in actions {
            let reponse = await traiter(action)
            do {
                try await cerveau.acquitterAction(action.id, corps: Data(reponse.utf8))
                acquittee(action.id)
            } catch {
                // Réponse gardée au journal : renvoyée telle quelle au prochain passage.
                signaler("acquittement \(action.id)", error)
                return
            }
        }
    }

    private var calendriersEnvoyes: [[String: String]]?

    /// Calendriers et listes où Nova peut écrire (sans rien demander : seulement si l'accès est déjà
    /// accordé), pour que le PC choisisse selon la demande. Envoyés seulement quand ils changent.
    func listeCalendriers() -> [[String: String]] {
        var liste: [[String: String]] = []
        for (type, nom, repli) in [(EKEntityType.event, "evenement", repliEvenements), (.reminder, "rappel", repliRappels)]
        where EKEventStore.authorizationStatus(for: type) == .fullAccess {
            let (tous, candidats) = candidats(type)
            let defaut = choisirParDefautICloud(candidats, noms: repli)
            for (i, c) in candidats.enumerated() where c.modifiable {
                liste.append(["identifiant": tous[i].calendarIdentifier, "titre": c.titre, "source": c.source,
                              "type": nom, "repli": i == defaut ? "oui" : "non"])
            }
        }
        return liste
    }

    private func envoyerCalendriers(_ cerveau: Cerveau) async {
        let liste = listeCalendriers()
        guard !liste.isEmpty, liste != calendriersEnvoyes else { return }
        do {
            let reponse = try await cerveau.envoyerCalendriers(try JSONSerialization.data(withJSONObject: ["calendriers": liste]))
            routesAbsentes.remove("calendriers")
            let recus = reponse["calendriers"] as? Int
            guard reponse["ok"] as? Bool == true, recus == liste.count else {
                // Réponse inattendue : la liste repartira à la prochaine heure.
                journal("calendriers : le PC n'a pas confirmé (\(liste.count) envoyés, réponse ok=\(reponse["ok"] ?? "absent"), calendriers=\(recus.map(String.init) ?? "absent"))")
                return
            }
            calendriersEnvoyes = liste
            journal("calendriers envoyés (\(liste.count)), confirmés par le PC")
        } catch {
            signaler("calendriers", error)
        }
    }

    private func envoyerIndex(_ cerveau: Cerveau) async {
        dernierIndex = Date()
        do {
            try autoriserNotes()
            let index = try indexNotes()
            let corps = try JSONSerialization.data(withJSONObject: ["notes": index])
            try await cerveau.envoyerIndexNotes(corps)
            routesAbsentes.remove("notes")
            journal("index des notes envoyé (\(index.count) notes)")
        } catch let echec as EchecAction {
            journal("index des notes : \(echec.message)")
            // Notes pas encore autorisée ou occupée : nouvel essai dans 5 min plutôt qu'une heure.
            dernierIndex = Date().addingTimeInterval(-3600 + 300)
        } catch {
            signaler("notes", error)
        }
    }

    // MARK: - Mode test local

    #if NOVA_TEST_FICHIER

    /// `~/Library/Application Support/Nova/actions-test.json` (`{"actions": [...], "index_notes": bool}`) :
    /// exécuté par le service sans passer par le PC, résultats dans `actions-test-resultats.json`.
    /// Sert aux essais de bout en bout avec les autorisations réelles de Nova. Compilé seulement dans
    /// un build d'essai (`NOVA_ECOUTE_TEST=1 nova/build-desktop.sh`), jamais dans l'app installée.
    private func testLocal() async {
        let fichier = dossierNova.appendingPathComponent("actions-test.json")
        guard let data = try? Data(contentsOf: fichier) else { return }
        try? FileManager.default.removeItem(at: fichier)
        let resultats = await executerFichier(data)
        let sortie = dossierNova.appendingPathComponent("actions-test-resultats.json")
        try? JSONSerialization.data(withJSONObject: resultats, options: [.prettyPrinted, .sortedKeys]).write(to: sortie, options: .atomic)
    }
    #endif

    /// Test local seulement (jamais servi au PC) : efface le dossier iCloud « Nova test » et, dans la
    /// corbeille de Notes, les notes de test dont le titre commence par « Nova test ».
    private func nettoyerTest() -> Any {
        do {
            return try notes("""
                const compte = Notes.accounts.byName('iCloud');
                const corbeille = ['Recently Deleted', 'Suppressions récentes', 'Supprimées récemment'];
                let dossiers = 0, notesEffacees = 0;
                for (const d of compte.folders.whose({name: 'Nova test'})()) {
                    for (const n of d.notes()) { Notes.delete(n); }
                    Notes.delete(d); dossiers++;
                }
                for (const d of compte.folders()) {
                    if (!corbeille.includes(d.name())) continue;
                    for (const n of d.notes()) { if (n.name().startsWith('Nova test')) { Notes.delete(n); notesEffacees++; } }
                }
                return JSON.stringify({dossiers_effaces: dossiers, notes_effacees_de_la_corbeille: notesEffacees});
            """)
        } catch {
            return ["erreur": (error as? EchecAction)?.message ?? error.localizedDescription]
        }
    }

    func executerFichier(_ data: Data) async -> [String: Any] {
        guard let objet = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return ["erreur": "fichier de test illisible"]
        }
        var resultats: [[String: Any]] = []
        var produits: [String: [String: Any]] = [:]
        for var brut in objet["actions"] as? [[String: Any]] ?? [] {
            // Test seulement : "$<id>.<clé>" reprend le résultat d'une action précédente du fichier,
            // pour créer puis annuler dans le même lot.
            if var params = brut["params"] as? [String: Any] {
                for (cle, valeur) in params {
                    guard let ref = valeur as? String, ref.hasPrefix("$"), let point = ref.firstIndex(of: ".") else { continue }
                    params[cle] = produits[String(ref[ref.index(after: ref.startIndex)..<point])]?[String(ref[ref.index(after: point)...])] ?? ref
                }
                brut["params"] = params
            }
            guard let action = Action(brut) else { continue }
            if action.type == "nettoyer_test" {
                resultats.append(["id": action.id, "type": action.type, "reponse": nettoyerTest()])
                continue
            }
            if action.type == "lire_note_test", let id = action.params["identifiant"] as? String {
                let corps = (try? notes(jxaNote + "return JSON.stringify(corps);", ["id": id])) ?? "illisible"
                resultats.append(["id": action.id, "type": action.type, "reponse": corps])
                continue
            }
            let reponse = await traiter(action)
            acquittee(action.id)
            let decode = (try? JSONSerialization.jsonObject(with: Data(reponse.utf8))) ?? reponse
            produits[action.id] = (decode as? [String: Any])?["resultat"] as? [String: Any]
            resultats.append(["id": action.id, "type": action.type, "reponse": decode])
        }
        var sortie: [String: Any] = ["actions": resultats]
        if objet["calendriers"] as? Bool == true { sortie["calendriers"] = listeCalendriers() }
        if objet["index_notes"] as? Bool == true {
            do {
                let index = try indexNotes()
                var parCompte: [String: Int] = [:]
                for n in index { parCompte["\(n["compte"] ?? "?")", default: 0] += 1 }
                let dossiers = Set(index.map { "\($0["compte"] ?? "?") / \($0["dossier"] ?? "?")" })
                sortie["index_notes"] = ["total": index.count, "par_compte": parCompte, "dossiers": dossiers.sorted(),
                                         "cles": index.first.map { Array($0.keys).sorted() } ?? []]
            } catch {
                sortie["index_notes"] = ["erreur": (error as? EchecAction)?.message ?? error.localizedDescription]
            }
        }
        return sortie
    }
}
