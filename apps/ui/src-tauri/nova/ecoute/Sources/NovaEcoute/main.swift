import Foundation

let arguments = Array(CommandLine.arguments.dropFirst())
setvbuf(stdout, nil, _IOLBF, 0)

func attendre(_ travail: @escaping () async -> Void) -> Never {
    Task {
        await travail()
        exit(0)
    }
    dispatchMain()
}

switch arguments.first {
case "--banc":
    // Compare WhisperKit et Parakeet sur les mêmes extraits (fichiers fournis par l'appelant).
    let fichiers = arguments.dropFirst().map { URL(fileURLWithPath: $0) }
    attendre {
        do {
            let consigne = ProcessInfo.processInfo.environment["NOVA_CONSIGNE"] ?? ""
            let modeleWhisper = ProcessInfo.processInfo.environment["NOVA_MODELE_WHISPER"] ?? "large-v3-v20240930_turbo"
            // NOVA_BANC=whisper|parakeet|hybride limite à un modèle ; NOVA_BANC_REPETER répète (mesures d'énergie).
            let choix = ProcessInfo.processInfo.environment["NOVA_BANC"] ?? "tous"
            let repeter = Int(ProcessInfo.processInfo.environment["NOVA_BANC_REPETER"] ?? "1") ?? 1
            var modeles: [Transcripteur] = []
            if choix == "hybride" {
                modeles.append(try await TranscripteurHybride(modeleWhisper: modeleWhisper, consigne: consigne))
            } else if choix != "parakeet" {
                let debut = Date()
                modeles.append(try await TranscripteurWhisper(modele: modeleWhisper, consigne: consigne))
                print("whisper chargé en \(String(format: "%.1f", Date().timeIntervalSince(debut))) s")
            }
            if choix != "whisper" && choix != "hybride" {
                let debut = Date()
                modeles.append(try await TranscripteurParakeet())
                print("parakeet chargé en \(String(format: "%.1f", Date().timeIntervalSince(debut))) s")
            }
            print("PRET")
            fflush(stdout)
            for fichier in fichiers {
                let audio = try lireFichier16k(fichier)
                let duree = Double(audio.count) / frequence
                for t in modeles {
                    _ = try await t.transcrire(Array(audio.prefix(16_000)))
                    for _ in 0..<repeter {
                        let d = Date()
                        let resultat = try await t.transcrire(audio)
                        let texte = "(\(resultat.modele)) \(resultat.texte)"
                        print("[\(fichier.lastPathComponent)] \(t.nom) \(String(format: "%.1f", duree)) s audio, \(Int(Date().timeIntervalSince(d) * 1000)) ms : \(texte)")
                    }
                }
            }
            print("FIN")
        } catch {
            print("erreur : \(error)")
        }
    }

case "--fichier":
    // Mode test : un fichier remplace le micro. Jamais utilisé par l'app.
    guard arguments.count >= 2 else {
        FileHandle.standardError.write("usage : nova-ecoute --fichier <audio>\n".data(using: .utf8)!)
        exit(2)
    }
    let url = URL(fileURLWithPath: arguments[1])
    attendre {
        let moteur = Moteur(mode: .test(fichier: url))
        await moteur.demarrer()
        if let erreur = await moteur.erreurCourante() {
            print("{\"erreur\": \"\(erreur)\"}")
            exit(1)
        }
        let debut = Date()
        do { try await moteur.jouerFichier(url) } catch {
            print("erreur : \(error.localizedDescription)")
            exit(1)
        }
        let duree = Date().timeIntervalSince(debut)
        let (envoye, erreurEnvoi) = await moteur.viderEnvoi()
        let encodeur = JSONEncoder()
        encodeur.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        for e in await moteur.evenementsTest {
            var copie = e
            if copie.auteur.vecteur != nil { copie.auteur.vecteur = "<\(copie.auteur.vecteur!.count) car. base64>" }
            print(String(data: try! encodeur.encode(copie), encoding: .utf8)!)
        }
        for d in await moteur.decisionsTest {
            print("adressage : " + String(data: try! JSONSerialization.data(withJSONObject: d, options: [.sortedKeys]), encoding: .utf8)!)
        }
        print("traitement \(String(format: "%.1f", duree)) s, modèle \(await moteur.nomModele()), rtf moyen \(String(format: "%.3f", await moteur.latenceMoyenne())), envoyé au PC : \(envoye) \(erreurEnvoi ?? "")")
    }

case "--actions":
    // Mode test : exécute les actions d'un fichier JSON (`{"actions":[...],"index_notes":bool}`) sans le PC.
    guard arguments.count >= 2, let data = FileManager.default.contents(atPath: arguments[1]) else {
        FileHandle.standardError.write("usage : nova-ecoute --actions <fichier.json>\n".data(using: .utf8)!)
        exit(2)
    }
    attendre {
        let resultats = await Executeur().executerFichier(data)
        print(String(data: try! JSONSerialization.data(withJSONObject: resultats, options: [.prettyPrinted, .sortedKeys]), encoding: .utf8)!)
    }

default:
    // Service : lancé par l'app Nova, piloté par stdin.
    let moteur = Moteur(mode: .service)
    ecouterStdin { commande in
        Task { await moteur.traiter(commande) }
    }
    Task { await moteur.demarrer() }
    // Exécuteur d'actions du PC : indépendant de l'écoute (tourne aussi quand elle est coupée).
    Task { await Executeur().boucle() }
    dispatchMain()
}
