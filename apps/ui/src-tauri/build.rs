use std::env;
use std::fs;
use std::path::PathBuf;

#[path = "build_support.rs"]
mod build_support;

use build_support::{
    resolve_sidecar_update_action, SidecarSnapshot, SidecarUpdateAction, APP_TAURI_COMMANDS,
};
use flate2;
#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;
use tauri_build::{AppManifest, Attributes};

fn is_truthy_env(name: &str) -> bool {
    env::var(name)
        .map(|value| {
            let value = value.trim();
            value == "1" || value.eq_ignore_ascii_case("true") || value.eq_ignore_ascii_case("yes")
        })
        .unwrap_or(false)
}

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=build_support.rs");
    println!("cargo:rerun-if-env-changed=TARGET");
    println!("cargo:rerun-if-env-changed=HAPPIER_HSETUP_SIDECAR_SOURCE");
    println!("cargo:rerun-if-env-changed=HAPPIER_SKIP_HSETUP_SIDECAR_BUILD");

    if is_truthy_env("HAPPIER_SKIP_HSETUP_SIDECAR_BUILD") {
        // `tauri-build` validates that sidecar/resource paths exist even when running `cargo test`.
        // Provide a tiny stub so local test runs don't require the real bootstrap binary to be built.
        // Real builds must not use this flag.
        if let Err(error) = ensure_hsetup_sidecar_stub() {
            panic!("failed to create bundled hsetup sidecar stub: {error}");
        }
        println!(
            "cargo:warning=Skipping hsetup sidecar bundling (HAPPIER_SKIP_HSETUP_SIDECAR_BUILD=1)."
        );
    } else {
        build_hsetup_sidecar().expect("failed to build bundled hsetup sidecar");
    }
    build_nova_speech();
    tauri_build::try_build(
        Attributes::new().app_manifest(AppManifest::new().commands(APP_TAURI_COMMANDS)),
    )
    .expect("failed to build tauri app ACLs")
}

fn ensure_hsetup_sidecar_stub() -> Result<(), String> {
    let manifest_dir =
        PathBuf::from(env::var("CARGO_MANIFEST_DIR").map_err(|error| error.to_string())?);
    let target = env::var("TARGET").map_err(|error| error.to_string())?;
    let filename = if target.contains("windows") {
        format!("hsetup-{target}.exe")
    } else {
        format!("hsetup-{target}")
    };

    let binaries_dir = manifest_dir.join("binaries");
    fs::create_dir_all(&binaries_dir).map_err(|error| error.to_string())?;

    let output_path = binaries_dir.join(&filename);
    if !output_path.is_file() {
        #[cfg(windows)]
        let bytes = b"@echo off\r\nexit /b 1\r\n".to_vec();
        #[cfg(not(windows))]
        let bytes = b"#!/bin/sh\nexit 1\n".to_vec();
        fs::write(&output_path, bytes).map_err(|error| error.to_string())?;

        #[cfg(unix)]
        {
            fs::set_permissions(&output_path, fs::Permissions::from_mode(0o755))
                .map_err(|error| error.to_string())?;
        }
    }

    // Keep the runtime lookup contract stable.
    println!("cargo:rustc-env=HAPPIER_HSETUP_SIDECAR_FILENAME={filename}");
    Ok(())
}

fn build_hsetup_sidecar() -> Result<(), String> {
    let manifest_dir =
        PathBuf::from(env::var("CARGO_MANIFEST_DIR").map_err(|error| error.to_string())?);
    let target = env::var("TARGET").map_err(|error| error.to_string())?;
    let filename = if target.contains("windows") {
        format!("hsetup-{target}.exe")
    } else {
        format!("hsetup-{target}")
    };
    let binaries_dir = manifest_dir.join("binaries");
    let output_path = binaries_dir.join(&filename);
    let default_source_path = if target.contains("windows") {
        manifest_dir
            .join("..")
            .join("..")
            .join("bootstrap")
            .join("dist")
            .join("bin")
            .join("hsetup.exe")
    } else {
        manifest_dir
            .join("..")
            .join("..")
            .join("bootstrap")
            .join("dist")
            .join("bin")
            .join("hsetup")
    };
    let source_path = env::var("HAPPIER_HSETUP_SIDECAR_SOURCE")
        .map(PathBuf::from)
        .unwrap_or(default_source_path);

    fs::create_dir_all(&binaries_dir).map_err(|error| error.to_string())?;
    println!("cargo:rerun-if-changed={}", source_path.display());

    if !source_path.is_file() {
        return Err(format!(
      "hsetup sidecar binary not found at {}. Build it first (recommended): yarn workspace @happier-dev/bootstrap build:binary",
      source_path.display()
    ));
    }

    let source_snapshot =
        SidecarSnapshot::from_path(&source_path).map_err(|error| error.to_string())?;
    let destination_snapshot = if output_path.is_file() {
        Some(SidecarSnapshot::from_path(&output_path).map_err(|error| error.to_string())?)
    } else {
        None
    };

    match resolve_sidecar_update_action(&source_snapshot, destination_snapshot.as_ref()) {
        SidecarUpdateAction::Noop => {}
        SidecarUpdateAction::Copy => {
            fs::copy(&source_path, &output_path).map_err(|error| error.to_string())?;
        }
        SidecarUpdateAction::PermissionsOnly => {
            #[cfg(unix)]
            {
                if let Some(mode) = source_snapshot.unix_mode {
                    fs::set_permissions(&output_path, fs::Permissions::from_mode(mode))
                        .map_err(|error| error.to_string())?;
                }
            }
        }
        SidecarUpdateAction::CopyAndPermissions => {
            fs::copy(&source_path, &output_path).map_err(|error| error.to_string())?;

            #[cfg(unix)]
            {
                if let Some(mode) = source_snapshot.unix_mode {
                    fs::set_permissions(&output_path, fs::Permissions::from_mode(mode))
                        .map_err(|error| error.to_string())?;
                }
            }
        }
    }

    println!("cargo:rustc-env=HAPPIER_HSETUP_SIDECAR_FILENAME={filename}");

    // Linux AppImage bundling can abort when linuxdeploy runs `ldd` on our sidecar binary.
    // Build a gzip archive so we can ship the archive as a resource and materialize it at runtime.
    if target.contains("linux") && !target.contains("android") {
        if let Err(error) = write_linux_hsetup_gzip(&output_path) {
            return Err(format!("failed to gzip hsetup sidecar: {error}"));
        }
    }
    Ok(())
}

fn write_linux_hsetup_gzip(source_path: &PathBuf) -> Result<(), String> {
    let bytes = fs::read(source_path).map_err(|error| error.to_string())?;
    let gzip_path = PathBuf::from(format!("{}.gz", source_path.display()));

    let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
    use std::io::Write;
    encoder
        .write_all(&bytes)
        .map_err(|error| error.to_string())?;
    let gz = encoder.finish().map_err(|error| error.to_string())?;
    fs::write(&gzip_path, gz).map_err(|error| error.to_string())?;
    Ok(())
}

/// Nova builds on Mac (`NOVA_NATIVE_SPEECH=1`): compiles Fred's dictation engine (Swift) into a static
/// library linked into the app, and enables `cfg(nova_speech)`. Other builds are left unchanged.
fn build_nova_speech() {
    println!("cargo::rustc-check-cfg=cfg(nova_speech)");
    println!("cargo::rustc-check-cfg=cfg(nova_app)");
    println!("cargo:rerun-if-env-changed=NOVA_NATIVE_SPEECH");
    let target = env::var("TARGET").unwrap_or_default();
    if !is_truthy_env("NOVA_NATIVE_SPEECH") || !target.ends_with("apple-darwin") {
        return;
    }
    // Nova Mac build marker for behaviors that are not speech (the pet over full-screen apps).
    println!("cargo:rustc-cfg=nova_app");
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let sources = [
        manifest_dir.join("../modules/nova-speech/ios/NovaSpeechCore.swift"),
        manifest_dir.join("nova/speech/NovaSpeechBridge.swift"),
        // Voix de Nova : synthèse Apple (AVSpeechSynthesizer) avec les voix système installées.
        manifest_dir.join("nova/speech/NovaVoixBridge.swift"),
        // Écoute ambiante : wifi et agenda lus par l'app (les autorisations macOS vont à l'app).
        manifest_dir.join("nova/ecoute/pont/NovaEcoutePont.swift"),
    ];
    for source in &sources {
        println!("cargo:rerun-if-changed={}", source.display());
    }
    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR"));
    let library = out_dir.join("libnovaspeech.a");
    let arch = if target.starts_with("aarch64") { "arm64" } else { "x86_64" };
    let sdk = std::process::Command::new("xcrun")
        .args(["--sdk", "macosx", "--show-sdk-path"])
        .output()
        .expect("xcrun --show-sdk-path");
    let sdk = String::from_utf8_lossy(&sdk.stdout).trim().to_string();
    let status = std::process::Command::new("xcrun")
        .arg("swiftc")
        .args(["-emit-library", "-static", "-parse-as-library", "-O", "-module-name", "NovaSpeech"])
        .args(["-target", &format!("{arch}-apple-macosx13.0"), "-sdk", &sdk])
        .arg("-o")
        .arg(&library)
        .args(&sources)
        .status()
        .expect("swiftc");
    assert!(status.success(), "swiftc failed for the Nova speech engine");

    let swiftc = std::process::Command::new("xcrun")
        .args(["--find", "swiftc"])
        .output()
        .expect("xcrun --find swiftc");
    let swiftc = PathBuf::from(String::from_utf8_lossy(&swiftc.stdout).trim());
    let toolchain_swift = swiftc
        .parent()
        .and_then(|bin| bin.parent())
        .map(|usr| usr.join("lib/swift/macosx"))
        .expect("swift toolchain");
    println!("cargo:rustc-link-search=native={}", out_dir.display());
    println!("cargo:rustc-link-lib=static=novaspeech");
    println!("cargo:rustc-link-search=native={}", toolchain_swift.display());
    println!("cargo:rustc-link-search=native=/usr/lib/swift");
    println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
    for framework in ["Foundation", "AVFoundation", "Speech", "CoreWLAN", "CoreLocation", "EventKit"] {
        println!("cargo:rustc-link-lib=framework={framework}");
    }
    println!("cargo:rustc-cfg=nova_speech");
}
