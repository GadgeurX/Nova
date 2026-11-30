#!/usr/bin/env bash
# Installe le build Mac de Nova dans /Applications. Usage : apps/ui/nova/install-desktop.sh
# Ferme Nova proprement, remplace /Applications/Nova.app, vérifie la signature, efface la copie de
# compilation (sinon Spotlight et le Launchpad montrent deux Nova), puis relance Nova.
set -euo pipefail
cd "$(dirname "$0")/.."
built="src-tauri/target/release/bundle/macos/Nova.app"
target="/Applications/Nova.app"

[[ -d "$built" ]] || { echo "Aucun build : lance d'abord nova/build-desktop.sh" >&2; exit 1; }
codesign --verify --deep "$built"

osascript -e 'tell application id "fr.gadgeurx.nova" to quit' >/dev/null 2>&1 || true
for _ in $(seq 1 15); do
  pgrep -f "$target/Contents/MacOS/" >/dev/null || break
  sleep 1
done

rm -rf "$target.old"
[[ -d "$target" ]] && mv "$target" "$target.old"
ditto "$built" "$target"
codesign --verify --deep "$target"
rm -rf "$target.old" "$built"
# Relaunch in the background: never take the screen from the user.
open -g "$target"
echo "Nova installée dans $target"
