#!/usr/bin/env bash
# Prebuild + build iOS de Nova. Usage :
#   apps/ui/nova/build-ios.sh sim                  # simulateur, sans signature
#   apps/ui/nova/build-ios.sh device               # iPhone (+ Apple Watch), signature automatique
# Le mode device demande un compte de l'équipe connecté dans Xcode (Réglages > Comptes).
# Équipe par défaut : WASSA (64Z6476XJF), celle de l'identifiant fr.gadgeurx.nova et de la clé APNs.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; source nova/nova.env; set +a
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 EXPO_UNSTABLE_WEB_MODAL=1
mode="${1:-sim}"

if [[ ! -d ios ]]; then
  yarn -s ensure:workspace:built
  npx expo prebuild --platform ios --no-install
  (cd ios && pod install)
fi

cd ios
if [[ $mode == sim ]]; then
  exec xcodebuild -workspace Nova.xcworkspace -scheme Nova -configuration Debug -sdk iphonesimulator \
    -destination 'generic/platform=iOS Simulator' -derivedDataPath build/dd CODE_SIGNING_ALLOWED=NO build
fi
: "${NOVA_APPLE_TEAM_ID:=64Z6476XJF}"
exec xcodebuild -workspace Nova.xcworkspace -scheme Nova -configuration Release -destination 'generic/platform=iOS' \
  -derivedDataPath build/dd-device DEVELOPMENT_TEAM="$NOVA_APPLE_TEAM_ID" CODE_SIGN_STYLE=Automatic \
  -allowProvisioningUpdates -allowProvisioningDeviceRegistration build
