//! Nova builds on Mac: Apple's speech synthesis (AVSpeechSynthesizer, `nova/speech/NovaVoixBridge.swift`)
//! for Nova's spoken replies with an installed system voice. Other builds keep the commands, which
//! then list no voice and refuse to speak.

use serde_json::Value;

#[cfg(nova_speech)]
mod native {
    use serde_json::Value;
    use std::collections::HashMap;
    use std::ffi::{c_char, CStr, CString};
    use std::sync::atomic::{AtomicI64, Ordering};
    use std::sync::{Mutex, OnceLock};
    use tokio::sync::oneshot;

    type Callback = extern "C" fn(i64, i32);

    extern "C" {
        fn nova_voix_set_callback(callback: Callback);
        fn nova_voix_liste(langue: *const c_char) -> *mut c_char;
        fn nova_voix_liberer(pointeur: *mut c_char);
        fn nova_voix_dire(voix: *const c_char, texte: *const c_char, jeton: i64);
        fn nova_voix_arreter();
    }

    /// Utterances being spoken: their end resolves the `nova_voix_dire` call that started them.
    fn en_cours() -> &'static Mutex<HashMap<i64, oneshot::Sender<bool>>> {
        static EN_COURS: OnceLock<Mutex<HashMap<i64, oneshot::Sender<bool>>>> = OnceLock::new();
        EN_COURS.get_or_init(|| {
            unsafe { nova_voix_set_callback(fin) };
            Mutex::new(HashMap::new())
        })
    }

    extern "C" fn fin(jeton: i64, fini: i32) {
        let envoi = en_cours().lock().ok().and_then(|mut attente| attente.remove(&jeton));
        if let Some(envoi) = envoi {
            let _ = envoi.send(fini == 1);
        }
    }

    pub fn liste(langue: &str) -> Value {
        let Ok(langue) = CString::new(langue) else { return Value::Array(Vec::new()) };
        let pointeur = unsafe { nova_voix_liste(langue.as_ptr()) };
        if pointeur.is_null() {
            return Value::Array(Vec::new());
        }
        let texte = unsafe { CStr::from_ptr(pointeur) }.to_string_lossy().into_owned();
        unsafe { nova_voix_liberer(pointeur) };
        serde_json::from_str(&texte).unwrap_or_else(|_| Value::Array(Vec::new()))
    }

    pub async fn dire(voix: &str, texte: &str) -> Result<bool, String> {
        static PROCHAIN: AtomicI64 = AtomicI64::new(1);
        let voix = CString::new(voix).map_err(|e| e.to_string())?;
        let texte = CString::new(texte).map_err(|e| e.to_string())?;
        let jeton = PROCHAIN.fetch_add(1, Ordering::Relaxed);
        let (envoi, reception) = oneshot::channel();
        en_cours().lock().map_err(|e| e.to_string())?.insert(jeton, envoi);
        unsafe { nova_voix_dire(voix.as_ptr(), texte.as_ptr(), jeton) };
        // A dropped sender (never happens while the synthesizer lives) reads as a stop.
        Ok(reception.await.unwrap_or(false))
    }

    pub fn arreter() {
        unsafe { nova_voix_arreter() };
    }
}

/// The installed system voices whose language starts with `langue` (`[{id, nom, langue, qualite}]`).
#[tauri::command]
pub fn nova_voix_liste(langue: String) -> Value {
    #[cfg(nova_speech)]
    {
        native::liste(&langue)
    }
    #[cfg(not(nova_speech))]
    {
        let _ = langue;
        Value::Array(Vec::new())
    }
}

/// Speaks `texte` with the system voice `voix`; resolves when it ends: true when finished, false
/// when stopped (`nova_voix_arreter`, or a newer utterance).
#[tauri::command]
pub async fn nova_voix_dire(voix: String, texte: String) -> Result<bool, String> {
    #[cfg(nova_speech)]
    {
        native::dire(&voix, &texte).await
    }
    #[cfg(not(nova_speech))]
    {
        let _ = (voix, texte);
        Err("unavailable".to_string())
    }
}

#[tauri::command]
pub fn nova_voix_arreter() {
    #[cfg(nova_speech)]
    native::arreter();
}
