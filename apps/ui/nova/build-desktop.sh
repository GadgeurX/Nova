#!/usr/bin/env bash
# Build local de l'app Mac Nova (Tauri). Usage : apps/ui/nova/build-desktop.sh [--no-sign] [--debug]
# Signature : identité « Apple Development: Romain » trouvée dans le trousseau (rien de secret ici).
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; source nova/nova.env; set +a
export LANG="${LANG:-en_US.UTF-8}"
# rust-toolchain.toml épingle Rust 1.94.1 : sur macOS 27, ses dylibs de macros procédurales sont
# refusées par dyld (« mis-aligned LINKEDIT string pool »). On compile Nova avec la toolchain stable.
export RUSTUP_TOOLCHAIN="${NOVA_RUSTUP_TOOLCHAIN:-stable}"

sign=1; extra=()
for arg in "$@"; do
  case "$arg" in
    --no-sign) sign=0 ;;
    --debug) extra+=(--debug) ;;
    *) extra+=("$arg") ;;
  esac
done

if [[ $sign == 1 && -z "${APPLE_SIGNING_IDENTITY:-}" ]]; then
  APPLE_SIGNING_IDENTITY="$(security find-identity -v -p codesigning | awk '/Apple Development: Romain/ {print $2; exit}')"
  export APPLE_SIGNING_IDENTITY
fi
if [[ $sign == 0 ]]; then
  unset APPLE_SIGNING_IDENTITY || true
  extra+=(--no-sign)
fi

# Écoute ambiante : binaire Swift `nova-ecoute` (SwiftPM : WhisperKit et FluidAudio), livré comme
# externalBin (tauri.nova.conf.json). Signé ici avec un identifiant fixe pour que l'accès au jeton
# du trousseau survive aux reconstructions.
triple="$(rustc -vV | awk '/^host:/ {print $2}')"
# NOVA_ECOUTE_TEST=1 : build d'essai seulement, avec le mode test par fichier `actions-test.json`
# (essais de l'exécuteur d'actions avec les autorisations réelles de Nova). Jamais pour l'app installée.
swift_test=()
[[ "${NOVA_ECOUTE_TEST:-}" == 1 ]] && swift_test=(-Xswiftc -DNOVA_TEST_FICHIER)
(cd src-tauri/nova/ecoute && xcrun swift build -c release --product nova-ecoute ${swift_test[@]+"${swift_test[@]}"})
mkdir -p src-tauri/binaries
cp src-tauri/nova/ecoute/.build/release/nova-ecoute "src-tauri/binaries/nova-ecoute-$triple"
if [[ $sign == 1 && -n "${APPLE_SIGNING_IDENTITY:-}" ]]; then
  codesign -f -s "$APPLE_SIGNING_IDENTITY" -i fr.gadgeurx.nova.ecoute --options runtime \
    --entitlements src-tauri/nova/Nova.entitlements "src-tauri/binaries/nova-ecoute-$triple"
fi

exec node ./scripts/runTauriCli.mjs build --config "$NOVA_TAURI_CONFIG" --bundles app ${extra[@]+"${extra[@]}"}
