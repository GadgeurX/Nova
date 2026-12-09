//! Nova (Mac) : écoute ambiante. L'app lance le binaire `nova-ecoute` (livré à côté d'elle comme
//! `externalBin`) et dialogue avec lui en JSON lignes : commandes sur son stdin, états sur son
//! stdout, journal sur son stderr (`~/Library/Logs/Nova/nova-ecoute.log`). Le binaire fait la
//! capture, la transcription, la scène et l'envoi du texte au PC ; l'app lui donne le contexte
//! qu'elle seule peut lire (nom du wifi, réunion de l'agenda), les signaux de la vue web (dictée,
//! voix de Nova), et affiche son état : menu de la barre, icône, point sur le pet.
//!
//! Hors build Nova Mac, tout est sans effet.

use serde::Deserialize;
use serde_json::Value;

/// Événement global : l'état de l'écoute a changé (`nova-ecoute-etat`, charge = l'état JSON).
pub const ETAT_EVENT: &str = "nova-ecoute-etat";

/// Événement vers la vue web : le jeton du cerveau est lisible (sans charge : la vue le demande
/// par `nova_cerveau_jeton`).
#[cfg_attr(not(nova_app), allow(dead_code))]
pub const JETON_EVENT: &str = "nova-cerveau-jeton-disponible";

/// Jeton du cerveau dans une ligne `{"type":"jeton","jeton"}` du binaire ; None sinon.
#[cfg_attr(not(nova_app), allow(dead_code))]
pub fn lire_jeton(ligne: &Value) -> Option<String> {
    if ligne.get("type").and_then(Value::as_str) != Some("jeton") {
        return None;
    }
    ligne.get("jeton").and_then(Value::as_str).map(str::trim).filter(|j| !j.is_empty()).map(str::to_string)
}

/// Événement vers la vue web : une phrase de l'écoute part à Nova (`{id, texte}`).
#[cfg_attr(not(nova_app), allow(dead_code))]
pub const PARLER_EVENT: &str = "nova-ecoute-parler";

/// Phrase que le binaire envoie à Nova : adressée à coup sûr, ou question en doute confirmée par
/// Romain après le petit son. Sa réponse est lue à voix haute.
#[cfg_attr(not(nova_app), allow(dead_code))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Parler {
    pub id: String,
    pub texte: String,
}

/// Ligne `{"type":"adressage","action":"parler","id","texte"}` du binaire ; None sinon.
#[cfg_attr(not(nova_app), allow(dead_code))]
pub fn lire_adressage(ligne: &Value) -> Option<Parler> {
    if ligne.get("type").and_then(Value::as_str) != Some("adressage") {
        return None;
    }
    let id = ligne.get("id").and_then(Value::as_str)?.to_string();
    let texte = ligne.get("texte").and_then(Value::as_str)?.to_string();
    (ligne.get("action").and_then(Value::as_str)? == "parler").then_some(Parler { id, texte })
}

/// Ce que la vue web signale : une dictée vers Nova en cours, la voix de Nova en cours de lecture.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignalVueWeb {
    #[serde(default)]
    pub dictee: Option<bool>,
    #[serde(default)]
    pub nova_parle: Option<bool>,
    #[serde(default)]
    pub texte: Option<String>,
}

/// La ligne du menu sous la case « Écoute ambiante », tirée de l'état du binaire.
pub fn detail_menu(etat: &Value) -> String {
    let texte = |cle: &str| etat.get(cle).and_then(Value::as_str).filter(|s| !s.is_empty());
    if let Some(erreur) = texte("erreur") {
        return format!("⚠ {erreur}");
    }
    if let Some(chargement) = texte("chargement") {
        return format!("Chargement : {chargement}…");
    }
    let mut detail = texte("raison").unwrap_or("en attente").to_string();
    if let Some(appel) = texte("appel") {
        detail.push_str(&format!(" · appel {appel}"));
    }
    let attente = etat.get("en_attente").and_then(Value::as_u64).unwrap_or(0);
    if attente > 0 {
        detail.push_str(&format!(" · {attente} en attente"));
    }
    detail
}

pub fn ecoute_active(etat: &Value) -> bool {
    etat.get("ecoute").and_then(Value::as_bool).unwrap_or(false)
}

/// Romain est en réunion : une réunion de l'agenda en cours (contexte du Mac), ou une appli
/// d'appel dont l'écoute capte l'autre côté (état de l'écoute).
pub fn en_reunion(contexte: &Value, etat: &Value) -> bool {
    let rempli = |v: Option<&Value>| v.and_then(Value::as_str).is_some_and(|t| !t.trim().is_empty());
    rempli(contexte.get("reunion")) || rempli(etat.get("appel"))
}

#[cfg(nova_app)]
mod native {
    use super::{Parler, SignalVueWeb, ETAT_EVENT, JETON_EVENT, PARLER_EVENT};
    use serde_json::{json, Value};
    use std::ffi::{c_char, CStr};
    use std::io::{BufRead, BufReader, Write};
    use std::path::PathBuf;
    use std::process::{ChildStdin, Command, Stdio};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};
    use tauri::{AppHandle, Emitter, Manager};

    extern "C" {
        fn nova_ecoute_demander_autorisations();
        fn nova_ecoute_contexte() -> *mut c_char;
        fn nova_ecoute_liberer(pointeur: *mut c_char);
    }

    #[derive(Default)]
    struct Interne {
        entree: Option<ChildStdin>,
        etat: Value,
        dictee: bool,
        nova_parle: bool,
        /// Jeton du cerveau lu par le binaire dans le trousseau (seul autorisé à le lire). Gardé
        /// en mémoire pour l'écran « Écoute ambiante », jamais écrit ni journalisé.
        jeton: Option<String>,
    }

    #[derive(Default, Clone)]
    pub struct Ecoute(Arc<Mutex<Interne>>);

    fn dossier_journaux() -> Option<PathBuf> {
        let home = std::env::var_os("HOME")?;
        let dossier = PathBuf::from(home).join("Library/Logs/Nova");
        std::fs::create_dir_all(&dossier).ok()?;
        Some(dossier)
    }

    fn chemin_binaire() -> Option<PathBuf> {
        let exe = std::env::current_exe().ok()?;
        let chemin = exe.parent()?.join("nova-ecoute");
        chemin.is_file().then_some(chemin)
    }

    pub fn contexte() -> Value {
        let pointeur = unsafe { nova_ecoute_contexte() };
        if pointeur.is_null() {
            return Value::Null;
        }
        let texte = unsafe { CStr::from_ptr(pointeur) }.to_string_lossy().into_owned();
        unsafe { nova_ecoute_liberer(pointeur) };
        serde_json::from_str(&texte).unwrap_or(Value::Null)
    }

    impl Ecoute {
        fn envoyer(&self, commande: Value) {
            let Ok(mut interne) = self.0.lock() else { return };
            let Some(entree) = interne.entree.as_mut() else { return };
            let ligne = format!("{commande}\n");
            if entree.write_all(ligne.as_bytes()).and_then(|_| entree.flush()).is_err() {
                interne.entree = None;
            }
        }

        fn envoyer_contexte(&self, ctx: &Value) {
            self.envoyer(json!({
                "cmd": "contexte",
                "ssid": ctx.get("ssid"),
                "reunion": ctx.get("reunion"),
                "agenda_en_cours": ctx.get("agenda_en_cours"),
            }));
        }

        pub fn etat(&self) -> Value {
            self.0.lock().map(|i| i.etat.clone()).unwrap_or(Value::Null)
        }

        pub fn basculer(&self) {
            self.envoyer(json!({ "cmd": "basculer" }));
        }

        pub fn activer(&self, active: bool) {
            self.envoyer(json!({ "cmd": "activer", "valeur": active }));
        }

        pub fn jeton(&self) -> Option<String> {
            self.0.lock().ok().and_then(|i| i.jeton.clone())
        }

        pub fn relire_reglages(&self) {
            self.envoyer(json!({ "cmd": "relire_reglages" }));
        }

        pub fn signal(&self, signal: SignalVueWeb) {
            let (dictee, parle) = {
                let Ok(mut interne) = self.0.lock() else { return };
                let dictee = signal.dictee.filter(|v| *v != interne.dictee);
                if let Some(v) = dictee {
                    interne.dictee = v;
                }
                let parle = signal.nova_parle.filter(|v| *v != interne.nova_parle || signal.texte.is_some());
                if let Some(v) = parle {
                    interne.nova_parle = v;
                }
                (dictee, parle)
            };
            if let Some(active) = dictee {
                self.envoyer(json!({ "cmd": "dictee", "active": active }));
            }
            if let Some(active) = parle {
                self.envoyer(json!({ "cmd": "nova_parle", "active": active, "texte": signal.texte }));
            }
        }

        fn recevoir_etat(&self, app: &AppHandle, etat: Value) {
            if let Ok(mut interne) = self.0.lock() {
                if interne.etat == etat {
                    return;
                }
                interne.etat = etat.clone();
            }
            crate::tray::set_nova_ecoute(app, super::ecoute_active(&etat), super::detail_menu(&etat));
            let _ = app.emit(ETAT_EVENT, etat);
        }
    }

    /// Lance le binaire et le relance s'il s'arrête (10 s, puis jusqu'à 5 min entre deux essais).
    pub fn demarrer(app: &AppHandle) {
        let Some(binaire) = chemin_binaire() else {
            log::warn!("nova-ecoute absent : écoute ambiante indisponible");
            return;
        };
        let ecoute = Ecoute::default();
        app.manage(ecoute.clone());
        let _ = app.run_on_main_thread(|| unsafe { nova_ecoute_demander_autorisations() });
        crate::tray::set_nova_ecoute(app, false, "Démarrage…".to_string());

        let app_lecture = app.clone();
        let ecoute_lecture = ecoute.clone();
        std::thread::Builder::new()
            .name("nova-ecoute".into())
            .spawn(move || {
                let mut attente = Duration::from_secs(10);
                loop {
                    let debut = Instant::now();
                    lancer_une_fois(&app_lecture, &ecoute_lecture, &binaire);
                    if debut.elapsed() > Duration::from_secs(600) {
                        attente = Duration::from_secs(10);
                    }
                    crate::tray::set_nova_ecoute(&app_lecture, false, "Écoute arrêtée, relance…".to_string());
                    std::thread::sleep(attente);
                    attente = (attente * 2).min(Duration::from_secs(300));
                }
            })
            .ok();

        // Contexte (wifi, agenda) : relu toutes les 20 s, envoyé quand il change.
        let ecoute_contexte = ecoute;
        std::thread::Builder::new()
            .name("nova-ecoute-contexte".into())
            .spawn(move || {
                let mut dernier = Value::Null;
                let mut dernier_envoi = Instant::now();
                loop {
                    let ctx = contexte();
                    let lien_vivant = ecoute_contexte.0.lock().map(|i| i.entree.is_some()).unwrap_or(false);
                    if lien_vivant && (ctx != dernier || dernier_envoi.elapsed() > Duration::from_secs(300)) {
                        ecoute_contexte.envoyer_contexte(&ctx);
                        dernier = ctx;
                        dernier_envoi = Instant::now();
                    }
                    std::thread::sleep(Duration::from_secs(20));
                }
            })
            .ok();
    }

    fn lancer_une_fois(app: &AppHandle, ecoute: &Ecoute, binaire: &PathBuf) {
        let journal = dossier_journaux()
            .and_then(|d| std::fs::OpenOptions::new().create(true).append(true).open(d.join("nova-ecoute.log")).ok());
        let mut commande = Command::new(binaire);
        commande.stdin(Stdio::piped()).stdout(Stdio::piped());
        match journal {
            Some(fichier) => commande.stderr(fichier),
            None => commande.stderr(Stdio::null()),
        };
        let mut enfant = match commande.spawn() {
            Ok(enfant) => enfant,
            Err(erreur) => {
                log::warn!("nova-ecoute : lancement impossible : {erreur}");
                return;
            }
        };
        let sortie = enfant.stdout.take();
        if let Ok(mut interne) = ecoute.0.lock() {
            interne.entree = enfant.stdin.take();
            interne.etat = Value::Null;
            // Les signaux de la vue web sont rejoués au nouveau processus.
            let (dictee, parle) = (interne.dictee, interne.nova_parle);
            interne.dictee = false;
            interne.nova_parle = false;
            drop(interne);
            ecoute.signal(SignalVueWeb { dictee: Some(dictee), nova_parle: Some(parle), texte: None });
        }
        // Le nouveau processus reçoit tout de suite le wifi et l'agenda, sans attendre la relecture.
        ecoute.envoyer_contexte(&contexte());
        if let Some(sortie) = sortie {
            for ligne in BufReader::new(sortie).lines() {
                let Ok(ligne) = ligne else { break };
                let Ok(valeur) = serde_json::from_str::<Value>(&ligne) else { continue };
                if valeur.get("type").and_then(Value::as_str) == Some("etat") {
                    ecoute.recevoir_etat(app, valeur);
                    continue;
                }
                if let Some(jeton) = super::lire_jeton(&valeur) {
                    let nouveau = ecoute.0.lock().map(|mut i| i.jeton.replace(jeton.clone()) != Some(jeton)).unwrap_or(false);
                    if nouveau {
                        let _ = app.emit(JETON_EVENT, ());
                    }
                    continue;
                }
                if let Some(Parler { id, texte }) = super::lire_adressage(&valeur) {
                    let _ = app.emit(PARLER_EVENT, json!({ "id": id, "texte": texte }));
                }
            }
        }
        if let Ok(mut interne) = ecoute.0.lock() {
            interne.entree = None;
        }
        let statut = enfant.wait();
        log::warn!("nova-ecoute s'est arrêté : {statut:?}");
    }
}

#[cfg(nova_app)]
pub use native::Ecoute;

/// Démarre l'écoute ambiante (build Nova Mac seulement).
pub fn register(app: &tauri::AppHandle) {
    #[cfg(nova_app)]
    native::demarrer(app);
    #[cfg(not(nova_app))]
    let _ = app;
}

/// Menu, raccourci : coupe l'écoute si elle tourne, sinon l'active à la main.
pub fn basculer(app: &tauri::AppHandle) {
    #[cfg(nova_app)]
    {
        use tauri::Manager;
        if let Some(ecoute) = app.try_state::<Ecoute>() {
            ecoute.basculer();
        }
    }
    #[cfg(not(nova_app))]
    let _ = app;
}

/// Raccourci global de la bascule : `raccourci` dans `~/Library/Application Support/Nova/ecoute.json`,
/// sinon Option-Commande-E. Build Nova Mac seulement.
pub fn register_shortcut(app: &tauri::AppHandle) {
    #[cfg(nova_app)]
    {
        use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
        let raccourci = std::env::var_os("HOME")
            .map(|home| std::path::PathBuf::from(home).join("Library/Application Support/Nova/ecoute.json"))
            .and_then(|chemin| std::fs::read(chemin).ok())
            .and_then(|octets| serde_json::from_slice::<Value>(&octets).ok())
            .and_then(|v| v.get("raccourci").and_then(Value::as_str).map(str::to_string))
            .unwrap_or_else(|| RACCOURCI_PAR_DEFAUT.to_string());
        let plugin = tauri_plugin_global_shortcut::Builder::new()
            .with_handler(|app, _raccourci, evenement| {
                if evenement.state() == ShortcutState::Pressed {
                    basculer(app);
                }
            })
            .build();
        if let Err(erreur) = app.plugin(plugin) {
            log::warn!("raccourci de l'écoute : extension indisponible : {erreur}");
            return;
        }
        if let Err(erreur) = app.global_shortcut().register(raccourci.as_str()) {
            log::warn!("raccourci de l'écoute « {raccourci} » refusé : {erreur}");
        }
    }
    #[cfg(not(nova_app))]
    let _ = app;
}

pub const RACCOURCI_PAR_DEFAUT: &str = "Alt+Super+KeyE";

#[tauri::command]
pub fn nova_ecoute_etat(app: tauri::AppHandle) -> Value {
    #[cfg(nova_app)]
    {
        use tauri::Manager;
        if let Some(ecoute) = app.try_state::<Ecoute>() {
            return ecoute.etat();
        }
    }
    let _ = app;
    Value::Null
}

/// Nova se tait pendant une réunion : lu au moment de lire une réponse, jamais suivi.
#[tauri::command]
pub async fn nova_en_reunion(app: tauri::AppHandle) -> bool {
    #[cfg(nova_app)]
    {
        use tauri::Manager;
        let etat = app.try_state::<Ecoute>().map(|ecoute| ecoute.etat()).unwrap_or(Value::Null);
        return en_reunion(&native::contexte(), &etat);
    }
    #[cfg(not(nova_app))]
    {
        let _ = app;
        false
    }
}

/// L'écran « Écoute ambiante » : écouter maintenant (`true`) ou couper (`false`), comme le menu.
#[tauri::command]
pub fn nova_ecoute_activer(app: tauri::AppHandle, active: bool) {
    #[cfg(nova_app)]
    {
        use tauri::Manager;
        if let Some(ecoute) = app.try_state::<Ecoute>() {
            ecoute.activer(active);
        }
    }
    #[cfg(not(nova_app))]
    let _ = (app, active);
}

/// Le jeton du cerveau pour l'écran « Écoute ambiante » ; None tant que l'écoute ne l'a pas lu.
#[tauri::command]
pub fn nova_cerveau_jeton(app: tauri::AppHandle) -> Option<String> {
    #[cfg(nova_app)]
    {
        use tauri::Manager;
        if let Some(ecoute) = app.try_state::<Ecoute>() {
            return ecoute.jeton();
        }
    }
    let _ = app;
    None
}

/// L'écran vient de changer un réglage sur le PC : l'écoute le relit sans attendre.
#[tauri::command]
pub fn nova_ecoute_relire_reglages(app: tauri::AppHandle) {
    #[cfg(nova_app)]
    {
        use tauri::Manager;
        if let Some(ecoute) = app.try_state::<Ecoute>() {
            ecoute.relire_reglages();
        }
    }
    let _ = app;
}

#[tauri::command]
pub fn nova_ecoute_signal(app: tauri::AppHandle, signal: SignalVueWeb) {
    #[cfg(nova_app)]
    {
        use tauri::Manager;
        if let Some(ecoute) = app.try_state::<Ecoute>() {
            ecoute.signal(signal);
        }
    }
    #[cfg(not(nova_app))]
    let _ = (app, signal);
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn en_reunion_par_l_agenda_ou_par_un_appel_capte() {
        assert!(en_reunion(&json!({ "reunion": "Daily Agence" }), &Value::Null));
        assert!(en_reunion(&Value::Null, &json!({ "ecoute": true, "appel": "Teams" })));
        assert!(!en_reunion(&json!({ "reunion": null, "ssid": "Maison" }), &json!({ "appel": null })));
        assert!(!en_reunion(&json!({ "reunion": " " }), &Value::Null));
    }

    #[test]
    fn la_ligne_du_menu_dit_pourquoi_et_ce_qui_attend() {
        let etat = json!({"ecoute": true, "raison": "wifi « Maison »", "appel": "teams", "en_attente": 3});
        assert_eq!(detail_menu(&etat), "wifi « Maison » · appel teams · 3 en attente");
        assert!(ecoute_active(&etat));

        let erreur = json!({"ecoute": false, "raison": "x", "erreur": "micro refusé"});
        assert_eq!(detail_menu(&erreur), "⚠ micro refusé");
        assert!(!ecoute_active(&erreur));

        assert_eq!(detail_menu(&json!({"chargement": "modèle parakeet"})), "Chargement : modèle parakeet…");
        assert_eq!(detail_menu(&Value::Null), "en attente");
    }

    #[test]
    fn le_raccourci_par_defaut_est_option_commande_e() {
        let raccourci: tauri_plugin_global_shortcut::Shortcut = RACCOURCI_PAR_DEFAUT.parse().unwrap();
        assert!(raccourci.matches(
            tauri_plugin_global_shortcut::Modifiers::ALT | tauri_plugin_global_shortcut::Modifiers::SUPER,
            tauri_plugin_global_shortcut::Code::KeyE
        ));
    }

    #[test]
    fn une_ligne_d_adressage_du_binaire_dit_quoi_faire() {
        let parler = json!({"type": "adressage", "action": "parler", "id": "adr-1", "texte": "Quel temps demain ?"});
        assert_eq!(
            lire_adressage(&parler),
            Some(Parler { id: "adr-1".into(), texte: "Quel temps demain ?".into() })
        );
        // Le doute ne s'affiche plus : seul le binaire le gère (petit son, puis écoute).
        let carte = json!({"type": "adressage", "action": "carte", "id": "adr-2", "texte": "Tu viens ?"});
        assert_eq!(lire_adressage(&carte), None);
        assert_eq!(lire_adressage(&json!({"type": "etat", "ecoute": true})), None);
        assert_eq!(lire_adressage(&json!({"type": "adressage", "action": "rien", "id": "x", "texte": "y"})), None);
        assert_eq!(lire_adressage(&json!({"type": "adressage", "action": "parler", "id": "x"})), None);
    }

    #[test]
    fn le_jeton_du_binaire_se_lit_et_rien_d_autre() {
        assert_eq!(lire_jeton(&json!({"type": "jeton", "jeton": " abc "})), Some("abc".to_string()));
        assert_eq!(lire_jeton(&json!({"type": "jeton", "jeton": ""})), None);
        assert_eq!(lire_jeton(&json!({"type": "etat", "jeton": "abc"})), None);
    }

    #[test]
    fn le_signal_de_la_vue_web_accepte_les_champs_absents() {
        let signal: SignalVueWeb = serde_json::from_str(r#"{"novaParle":true,"texte":"Bonjour"}"#).unwrap();
        assert_eq!(signal.nova_parle, Some(true));
        assert_eq!(signal.dictee, None);
    }
}
