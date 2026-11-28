# Nova (fork de Happier)

> **Règle du fork : on n'enlève aucune fonction de Happier, on ne fait qu'en ajouter.**
> La création de sessions, les réglages, les modes et les fournisseurs voix existants restent intacts.
> Les fonctions de Nova s'ajoutent (nouveaux fournisseurs, options en plus). Pour l'identité, les mises
> à jour et la publication, on ajoute un profil ou une config Nova sans supprimer ceux d'origine.

Nova est le fork personnel de [Happier](https://github.com/happier-dev/happier) (MIT) qui ajoute la voix
à l'assistant NOVA.

- Dépôt : `origin` = https://github.com/GadgeurX/Nova, `upstream` = https://github.com/happier-dev/happier
- Branche de travail : `nova`, partie de `ui-desktop-v0.2.23` / `ui-mobile-v0.2.23` (commit `04021cc`).
- Outillage : Node 24.22.1 (`.node-version`, via fnm), Yarn 1.22.22 (corepack), Rust stable, Xcode.

## Identité de l'app

| | Happier (officiel, inchangé) | Nova |
|---|---|---|
| Nom | Happier | Nova |
| Identifiant iOS / Mac | `dev.happier.app` | `fr.gadgeurx.nova` |
| Schéma d'URL | `happier` | `nova` |
| Expo Updates (OTA) | actif | coupé (`HAPPIER_EXPO_UPDATES_DISABLED=1`) |
| Updater Tauri | releases officielles | neutralisé (endpoint inexistant du fork) |

Tous les réglages non secrets sont dans [`apps/ui/nova/nova.env`](apps/ui/nova/nova.env).
Aucun secret (clé, mot de passe, jeton) ne doit être versionné.

## Ce que le fork ajoute (sans rien retirer)

- `apps/ui/app.config.js` : variable optionnelle `HAPPIER_EXPO_UPDATES_DISABLED` (absente = comportement officiel).
- `apps/ui/eas.json` : profils `nova` et `nova-dev-client`, sans channel ni bloc `submit`. Les blocs
  `submit` d'origine (compte Apple du mainteneur) ne servent pas pour Nova.
- `apps/ui/src-tauri/tauri.nova.conf.json` : config Tauri fusionnée par-dessus `tauri.conf.json`
  (nom, identifiant, schéma `nova`, updater neutralisé, Info.plist et entitlements propres).
- `apps/ui/src-tauri/nova/Info.plist` : `NSMicrophoneUsageDescription` et
  `NSSpeechRecognitionUsageDescription` en français.
- `apps/ui/src-tauri/nova/Nova.entitlements` : `allow-jit` (comme l'officiel) plus
  `com.apple.security.device.audio-input`. Le fichier officiel
  `scripts/pipeline/release/bun-standalone.entitlements.plist` n'est pas touché (un test le protège).
- `apps/ui/sources/voice/output/webAudioContext.ts` : déblocage de l'AudioContext partagé à chaque geste
  utilisateur tant qu'il n'est pas actif. La WKWebView (app Mac Tauri, Safari) garde l'AudioContext
  suspendu hors geste ; les réponses vocales arrivent en asynchrone, longtemps après le geste qui a lancé
  la conversation, donc la synthèse vocale restait muette. Sans effet là où la lecture est déjà permise.

## Construire

App Mac (local, signée avec l'identité « Apple Development » de Romain trouvée dans le trousseau) :

```bash
apps/ui/nova/build-desktop.sh            # build release, bundle .app
apps/ui/nova/build-desktop.sh --no-sign  # premier essai sans signature
```

Résultat : `apps/ui/src-tauri/target/release/bundle/macos/Nova.app`.

Prérequis du build Mac : Bun 1.4.4 (version de la CI, pour le binaire `hsetup` ;
`npm install -g bun@1.4.4` sous Node 24). Le script force la toolchain Rust `stable` : la 1.94.1
épinglée par `rust-toolchain.toml` produit des dylibs de macros que dyld refuse sur macOS 27.

App iPhone (prebuild Expo + pods + xcodebuild, identité Nova) :

```bash
apps/ui/nova/build-ios.sh sim                                    # simulateur, sans signature
NOVA_APPLE_TEAM_ID=<équipe> apps/ui/nova/build-ios.sh device     # iPhone, signature automatique
```

Le dossier `apps/ui/ios` est généré (ignoré par git). Le mode device demande un compte de l'équipe
Apple connecté dans Xcode ; la signature automatique crée alors l'identifiant `fr.gadgeurx.nova`
(avec Push Notifications) et le profil de développement.

Build Expo à la main avec l'identité Nova :

```bash
set -a; source apps/ui/nova/nova.env; set +a
```

puis les commandes Expo habituelles du dossier `apps/ui`. Avec EAS : `eas build --profile nova`.

## Suivre l'officiel

```bash
git fetch upstream --tags
```

puis rebase ou merge de `nova` sur le prochain tag stable `ui-desktop-v*` / `ui-mobile-v*`.
