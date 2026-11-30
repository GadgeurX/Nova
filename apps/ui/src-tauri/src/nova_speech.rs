//! Nova builds on Mac: Fred's on-device dictation (Swift, `modules/nova-speech`) exposed to the
//! webview. `build.rs` compiles the Swift sources when `NOVA_NATIVE_SPEECH=1`; other builds keep
//! the commands, which then answer `unavailable`.

use serde::Serialize;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NovaSpeechEvent {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub text: String,
    pub rms: f32,
    pub duration: f64,
}

#[cfg(nova_speech)]
mod native {
    use super::NovaSpeechEvent;
    use std::ffi::{c_char, CStr, CString};
    use std::sync::OnceLock;
    use tauri::{AppHandle, Emitter};

    type Callback = extern "C" fn(i32, *const c_char, f32, f64);

    extern "C" {
        fn nova_speech_set_callback(callback: Callback);
        fn nova_speech_is_available(locale: *const c_char) -> bool;
        fn nova_speech_start(locale: *const c_char, contextual_json: *const c_char, voice_processing: bool);
        fn nova_speech_finish();
        fn nova_speech_cancel();
    }

    static APP: OnceLock<AppHandle> = OnceLock::new();

    extern "C" fn on_event(kind: i32, text: *const c_char, rms: f32, duration: f64) {
        let Some(app) = APP.get() else { return };
        let text = if text.is_null() {
            String::new()
        } else {
            unsafe { CStr::from_ptr(text) }.to_string_lossy().into_owned()
        };
        let kind = match kind {
            0 => "partial",
            1 => "final",
            2 => "level",
            3 => "error",
            5 => {
                super::append_log_line(&text);
                return;
            }
            _ => "started",
        };
        if kind == "started" || kind == "error" {
            super::append_log_line(&format!("native {kind}: {text}"));
        }
        let _ = app.emit("nova-speech", NovaSpeechEvent { kind, text, rms, duration });
    }

    fn ensure_bound(app: &AppHandle) {
        if APP.set(app.clone()).is_ok() {
            unsafe { nova_speech_set_callback(on_event) };
        }
    }

    pub fn is_available(app: &AppHandle, locale: &str) -> bool {
        ensure_bound(app);
        let Ok(locale) = CString::new(locale) else { return false };
        unsafe { nova_speech_is_available(locale.as_ptr()) }
    }

    pub fn start(app: &AppHandle, locale: &str, contextual_strings: &[String], voice_processing: bool) -> Result<(), String> {
        ensure_bound(app);
        let locale = CString::new(locale).map_err(|error| error.to_string())?;
        let json = serde_json::to_string(contextual_strings).map_err(|error| error.to_string())?;
        let json = CString::new(json).map_err(|error| error.to_string())?;
        unsafe { nova_speech_start(locale.as_ptr(), json.as_ptr(), voice_processing) };
        Ok(())
    }

    pub fn finish() {
        unsafe { nova_speech_finish() };
    }

    pub fn cancel() {
        unsafe { nova_speech_cancel() };
    }
}

#[tauri::command]
pub fn nova_speech_is_available(app: tauri::AppHandle, locale: String) -> bool {
    #[cfg(nova_speech)]
    {
        native::is_available(&app, &locale)
    }
    #[cfg(not(nova_speech))]
    {
        let _ = (app, locale);
        false
    }
}

/// Starts listening; `started` or `error` follows as a `nova-speech` event.
#[tauri::command]
pub fn nova_speech_start(
    app: tauri::AppHandle,
    locale: String,
    contextual_strings: Vec<String>,
    voice_processing: bool,
) -> Result<(), String> {
    #[cfg(nova_speech)]
    {
        native::start(&app, &locale, &contextual_strings, voice_processing)
    }
    #[cfg(not(nova_speech))]
    {
        let _ = (app, locale, contextual_strings, voice_processing);
        Err("unavailable".to_string())
    }
}

#[tauri::command]
pub fn nova_speech_finish() {
    #[cfg(nova_speech)]
    native::finish();
}

#[tauri::command]
pub fn nova_speech_cancel() {
    #[cfg(nova_speech)]
    native::cancel();
}

/// Nova builds on Mac: one diagnostic line for Fred's dictation, appended to
/// `~/Library/Logs/Nova/nova-speech.log` (the webview keeps no readable log). No-op elsewhere.
#[tauri::command]
pub fn nova_speech_log(line: String) {
    append_log_line(&line);
}

#[cfg_attr(not(nova_speech), allow(dead_code))]
pub(crate) fn append_log_line(line: &str) {
    #[cfg(nova_speech)]
    {
        use std::io::Write;
        let Some(home) = std::env::var_os("HOME") else { return };
        let dir = std::path::PathBuf::from(home).join("Library/Logs/Nova");
        if std::fs::create_dir_all(&dir).is_err() {
            return;
        }
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let line: String = line.chars().take(500).collect();
        if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("nova-speech.log")) {
            let _ = writeln!(file, "{stamp} {line}");
        }
    }
    #[cfg(not(nova_speech))]
    {
        let _ = line;
    }
}
