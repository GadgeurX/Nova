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

## Voix Nova (phase 5.2)

Code isolé dans `apps/ui/sources/voice/nova/`, avec des points d'accroche courts dans le code Happier.
Les réglages sont propres à chaque appareil (MMKV, clé `nova-voice-prefs-v1`), dans
**Réglages > Voix**, groupe **Voix Nova** sous les réglages STT/TTS du mode local.

| Réglage | Défaut Nova | Effet |
|---|---|---|
| Texte en direct | oui | La dictée s'affiche dans la barre de saisie pendant qu'on parle. Device STT : résultats intermédiaires. Whisper (web et Mac) : toutes les 1,2 s l'audio cumulé part vers `/stt`, une requête à la fois, réponses périmées ignorées. Le texte tapé avant la dictée est gardé et rendu à la fin. |
| Mains libres avec Whisper | oui sur web et Mac, non sur iPhone | Détecteur de fin de parole par énergie micro (AnalyserNode, seuil adaptatif au bruit) : envoi automatique, puis réécoute une fois la réponse vocale finie (jamais pendant la lecture). Un appui sur le micro envoie tout de suite et sort du mains libres. |
| Délai de silence (ms) | 800 | Silence qui termine une phrase en mains libres (200 à 5000). |
| Couper la réponse en parlant | non | Pendant la lecture, parler 300 ms coupe la réponse et réécoute. Pas encore d'annulation d'écho : à utiliser au casque. |
| Lecture des réponses | Phrase résumée | **Phrase résumée** : seule une phrase courte est lue. Les messages vocaux demandent à l'agent de finir par une ligne `🔊` (une ou deux phrases, 25 mots maximum) ; la consigne est envoyée avec le message mais le fil n'affiche que tes mots (`displayText`). Sans ligne `🔊`, la première phrase utile (hors titres, listes, tableaux, code) coupée à 200 caractères ; jamais de code ni de tableau. **Réponse complète** : phrase par phrase, code remplacé par « J'ai mis le code à l'écran », tableaux ignorés. **Désactivée** : rien n'est lu. **Comme Happier d'origine** : lecture d'origine, sans rien de Nova. |
| Voix Edge (Henri) | bouton | Passe le TTS sur `https://nova.tail9bf1b2.ts.net/tts-edge/v1`, voix `fr-FR-HenriNeural`. |

TTS Edge par défaut : dans une build Nova, un adaptateur vocal local dont les réglages n'ont encore
aucun choix TTS enregistré prend Edge (`sync/domains/settings/novaVoiceDefaults.ts`). Un choix existant
(Kokoro par exemple) n'est jamais écrasé : utiliser le bouton « Voix Edge (Henri) ».

Tout est piloté par `EXPO_PUBLIC_NOVA_VOICE_DEFAULTS=1` dans `nova/nova.env`. Sans cette variable
(build Happier officielle), chaque option vaut « non » par défaut et Happier se comporte comme avant.
Pour désactiver une fonction : couper son interrupteur dans Réglages > Voix > Voix Nova. Couper à la
fois « Texte en direct » et « Mains libres » rend aussi l'enregistreur Whisper d'origine (expo-audio).

Voix de Nova (`voice/nova/voix/`, réglage « Voix de Nova », par appareil) : `Automatique` (défaut)
prend une voix système française Premium installée, sinon le TTS des réglages (Kokoro sur le PC) ;
on peut aussi forcer Kokoro ou choisir une voix système (liste des voix françaises installées,
Premium en tête, bouton d'essai). Une voix choisie puis désinstallée repasse sur Kokoro. Synthèse
Apple sur l'appareil (AVSpeechSynthesizer) : sur Mac par le pont natif (`nova_voix_liste`,
`nova_voix_dire`, `nova_voix_arreter`, `src-tauri/nova/speech/NovaVoixBridge.swift`), sur iPhone par
expo-speech. Une voix Premium se reconnaît à son identifiant (`…premium…`) : macOS déclare par exemple
Daniel Premium (`com.apple.ttsbundle.siri_Daniel_fr-FR_premium`) en qualité « enhanced ». Le point
d'entrée est `speakWithLocalTtsProvider` ; l'interruption (arrêt de la lecture) et le signal « Nova
parle » envoyé à l'écoute ambiante (pas d'écho capté) restent les mêmes.
Si la voix Apple échoue, l'erreur est écrite dans `~/Library/Logs/Nova/nova-speech.log`
(« Apple voice … failed »), sans repli sur une autre voix.

Lecture de la conversation Nova (`voice/nova/novaSessionAnnouncer.ts`, monté par
`NovaSessionAnnouncerMount` sur Mac) : tant que l'app tourne, le lecteur se déclare consommateur de
la conversation (`registerSessionRealtimeTranscriptConsumer`, sans quoi une conversation fermée ne
reçoit pas ses nouveaux messages) et la ligne 🔊 de chaque réponse de la conversation Nova est lue, que le message ait été tapé, relayé par le Surveillant ou envoyé d'un autre
appareil, pastille et écoute ambiante allumées ou non. Quand la pastille tourne dans cette session,
la lecture passe par elle (micro en pause). Un tour vocal (pastille, dictée de session, phrase de
l'écoute ambiante) marque son message et lit lui-même sa réponse ; s'il cesse d'attendre avant la
réponse, la conversation la lira. Plusieurs messages d'affilée : une seule lecture, celle de la
dernière réponse. Silence pendant une réunion (`nova_en_reunion` : réunion de l'agenda en cours, ou
appel capté par l'écoute) et pendant une dictée qui écoute ; la réponse reste affichée.

Protections de la lecture Nova (`voice/nova/novaSpeechQueue.ts`, tous les modes sauf « Comme
Happier ») : jamais plus de 200 caractères par requête TTS, phrases sans lettre jamais envoyées
(`|---|` renvoyait un audio vide qui bloquait la lecture), une phrase en échec ou vide est sautée,
une seule requête d'avance, et un chien de garde par phrase (8 s plus 0,16 s par caractère) coupe
une lecture qui ne se termine jamais, pour que l'état « parle » et le mains libres ne restent pas
bloqués.

Points d'accroche dans le code Happier :

- `voice/local/localVoiceEngine.ts` : entrée Whisper Nova sur web, réécoute mains libres, interruption.
- `voice/input/DeviceSttController.ts` : rappel optionnel `onTranscript` (texte intermédiaire).
- `voice/input/HttpSttController.ts` : extension du fichier selon le type réel du blob (mp4 dans la WKWebView).
- `voice/output/speakAssistantText.ts`, `voice/output/speakBufferedSpeech.ts` : file de lecture Nova (la boucle d'origine reste pour « Comme Happier »).
- `voice/local/sendVoiceTextTurn.ts` : consigne `🔊`, choix de la phrase dite, mode Désactivée.
- `components/sessions/shell/SessionView.tsx` : texte en direct dans la barre de saisie.
- `voice/settings/panels/Local*Section.tsx` : groupe de réglages Voix Nova.
- `sync/domains/settings/voiceSettings.ts` : TTS Edge par défaut (build Nova seulement).
- `text/translations/*.ts` : clés `nova.voice.*`.

Limites connues : en mode `direct_session`, la phrase est dite quand le tour de la session se termine
(la ligne `🔊` arrive en fin de réponse) ; la ligne `🔊` reste visible en bas de la réponse. Le mode
agent garde sa propre lecture en flux (le mode Phrase résumée ne s'y applique pas, Désactivée oui). Sur iPhone le Whisper
reste en appui pour parler, sans texte partiel (le texte en direct marche avec Device STT).

## Mode vocal Agent et artefacts

« Demander à Nova » passe par le mode vocal Agent de Happier (la barre d'accueil du fork est retirée).
Builds Nova : l'agent vocal tourne dans `C:\Users\romai\assistant` sur `DESKTOP-RNU4KGO` (réglages
« Dossier du mode Agent » et « Machine du mode Agent », dans Réglages > Voix ; machine indisponible =
erreur visible, jamais une autre machine). Il y lit le CLAUDE.md de coordinatrice et le MCP
nova-sessions. La fin d'une exécution de l'agent vocal n'est plus renvoyée dans sa session.
Artefacts : entrée en haut de la barre latérale (écrans larges) et dans Réglages (téléphone) ; adresse
des pages et compagnon flottant dans le groupe « Compagnon » des réglages Voix Nova.

## Compagnon hors de l'app

Builds Nova seulement ; le compagnon d'Happier reste intact ailleurs.

- iPhone : le compagnon n'est plus dessiné dans l'app. Dehors, une activité en direct (écran
  verrouillé, Dynamic Island) montre le compagnon dans son état et la session la plus importante
  (ce qu'elle fait ou attend). Le PC (aiguillage, `activite.mjs`) en est le seul auteur : il la
  démarre (un seul push de démarrage par épisode), la met à jour (avec une date de péremption à
  5 min, « Plus à jour » au-delà) et la termine quand Nova est au repos. Il ne suit que le travail de
  Nova et les demandes de permission de toutes les sessions. L'app ne calcule aucun contenu : elle
  ferme les activités en trop et renvoie au PC ses jetons (démarrage, mise à jour) à chaque ouverture
  et retour au premier plan.
- iPhone, essai : « Compagnon flottant » (Réglages de Demander à Nova) met le compagnon animé en
  image dans l'image quand on quitte l'app (source « appel vidéo » d'AVKit, session audio active).
- Mac : la fenêtre flottante du compagnon se cache quand Nova est au premier plan.

Code : `apps/ui/modules/nova-companion` (module natif et extension widget),
`apps/ui/plugins/withNovaCompanionLiveActivity.js` (cible `NovaCompanionWidget`, App Group
`group.<bundle>`), `apps/ui/sources/nova/companion`. L'extension et l'App Group demandent un compte
Apple de l'équipe connecté dans Xcode ; `NOVA_IOS_LIVE_ACTIVITY=0` construit sans eux (prebuild
`--clean` pour retirer une cible déjà ajoutée).

## Non-lus de la conversation Nova et notifications

Ce qui est nouveau dans la conversation Nova suit le curseur de lecture de la session
(`lastViewedSessionSeq`, côté serveur, donc le même sur l'iPhone et le Mac). Un message est lu quand
la conversation est affichée à l'écran (règle de l'app), ou quand l'Assistant vocal l'a dit à voix
haute (`nova/unread/markNovaConversationHeard.ts`).

- Pastille sur le bouton qui ouvre la conversation dans la surface vocale : nombre de réponses de
  Nova non lues, ou un point quand les messages ne sont pas chargés sur cet appareil (état non-lu de
  la liste des sessions). Le bouton, et une notification de la conversation, l'ouvrent au premier
  non-lu (`jumpSeq`).
- Ligne « Nouveaux messages » au premier message nouveau à l'ouverture ; elle reste en place pendant
  la lecture (`nova/unread/novaUnreadMarker.ts`).
- Messages « [Surveillant Nova] » affichés sur une ligne discrète, dépliable d'un appui.
- Notifications de fin de tour (composées par le CLI sur le PC, et par l'app pour ses notifications
  locales) : titre « Nova » pour la conversation Nova (étiquette `nova-coordinateur` ou conversation
  vocale), sinon le titre de la session ; corps d'une phrase, la ligne 🔊 si la réponse en a une,
  sinon la première phrase utile sans Markdown, coupée vers 100 caractères
  (`packages/protocol/src/text/spokenSummary.ts`, partagé avec la voix). Le changement côté CLI ne
  prend effet qu'une fois le CLI du PC recompilé (voir plus bas).
- « Notifications : seulement Nova » (`notificationsSettingsV1.novaOnly`, réglage du compte, absent =
  activé) : seule la conversation Nova notifie ; une autre session ne notifie que ses demandes de
  permission. Une seule règle, `packages/protocol/src/nova/novaNotificationFilter.ts`, appliquée par
  le dispatcher des push du CLI (`dispatchActivityNotification.ts`, avec les métadonnées de la
  session) et par les notifications locales de l'app (`ActivityLocalNotificationRuntime.tsx`).
  Laissés passer : `happier notify` (envoi explicite) et une fin de tour envoyée avant le chargement
  des réglages du compte au démarrage du CLI. Les notifications des services connectés (quota,
  changement de compte) d'une autre session sont filtrées.
- Pas de regroupement par conversation (`thread-id`) : le service de push d'Expo ne transmet pas ce
  champ. Il faudrait une extension de notification iOS (Notification Service Extension) qui le pose
  à partir de `data.sessionId`.

## Icône Nova

Source `apps/ui/nova/icone/nova-icon.svg`, rendu opaque 1024 `nova-icon-1024.png` (sharp). Mac :
`src-tauri/nova/icons` (généré par `tauri icon`), référencé par `tauri.nova.conf.json`, et
`NOVA_DISABLE_RUNTIME_DOCK_ICON=1` garde cette icône dans le Dock. iOS : `EXPO_APP_ICON` dans
`nova/nova.env`. Les icônes d'Happier ne sont pas touchées.

## Marque Nova dans l'interface

Build Nova seulement (`EXPO_PUBLIC_NOVA_BRAND=1` dans `nova/nova.env`) ; la build Happier officielle
ne change pas.

- Textes : `t()` et `tLoose()` (`sources/text/i18n.ts`) passent par `brandDisplayText`
  (`sources/nova/brand/novaBrand.ts`) qui remplace le mot `Happier` par `Nova` dans toutes les langues
  (« d’Happier » devient « de Nova »). Les noms en minuscules (commande `happier`, `happier.dev`,
  schémas d'URL, clés de stockage, en-têtes `X-Happier-*`) ne sont jamais touchés. Titre du menu de
  la barre des menus : `buildDesktopTrayState.ts`.
- Logos : `sources/nova/brand/brandImages.ts` choisit la tuile et le logotype Nova
  (`sources/assets/images/nova/`, générés par `node nova/marque/generate.mjs` depuis
  `nova/icone/nova-icon.svg`). Points d'appel : en-têtes, barre latérale, accueil sans session,
  réglages, écran de blocage, accueil non connecté.
- Mac : icône de la barre des menus `src-tauri/nova/icons/tray/tray-template.png` (choisie quand
  l'identifiant est `fr.gadgeurx.nova`), infobulle et « Quitter » du menu tirés du nom du produit.
- Laissés tels quels exprès : identifiant `dev.happier.*` côté officiel, schéma `happier-nova`
  (QR de liaison), commande et paquets `happier`, serveur officiel « Happier Cloud » (c'est son nom),
  écrans de développement (`app/(app)/dev`), messages de journal et de débogage.

## Écoute ambiante (Mac, phase 1)

Build Nova Mac seulement. L'app lance `nova-ecoute`, un binaire Swift (SwiftPM, macOS 14.2+) livré
comme `externalBin` à côté de `nova-desktop` ; ils dialoguent en JSON lignes (commandes sur stdin,
états sur stdout, journal sur stderr dans `~/Library/Logs/Nova/nova-ecoute.log`, sans jamais le
texte transcrit). Si le binaire s'arrête, l'app le relance (10 s, puis jusqu'à 5 min d'écart).

Chaîne (tout en mémoire, aucun fichier audio) : micro intégré (AVAudioEngine, traitement vocal
pendant un appel) et, pendant un appel, tap Core Audio sur l'appli d'appel (`source: "systeme"`) ;
VAD Silero (FluidAudio) ; diarisation et empreintes FluidAudio ; transcription WhisperKit
`large-v3-turbo` (`fr` imposé, consigne `consigne_whisper` du PC) sur secteur ; sur batterie, Parakeet TDT
v3 repris par Whisper quand son texte n'est pas du français (`meta.modele_stt` dit lequel a servi) ;
SoundAnalysis ; scène ; événements `v = 1` vers `POST /cerveau/v1/evenements` par lots de
10 s, via la file `~/Library/Application Support/Nova/ecoute-file.db` (texte seulement).

| Élément | Où |
|---|---|
| Binaire et logique (scène, commande vocale, hallucinations, file) | `src-tauri/nova/ecoute/` (`swift test` pour le cœur) |
| Wifi (CoreWLAN) et réunion de l'agenda (EventKit), autorisations | `src-tauri/nova/ecoute/pont/NovaEcoutePont.swift` (dans la bibliothèque de la dictée) |
| Lancement, menu, raccourci | `src-tauri/src/nova_ecoute.rs`, `tray.rs`, `tray/model.rs` |
| Signaux dictée / voix de Nova, point sur le pet | `sources/nova/ecoute/` |
| Écran « Écoute ambiante » (passages, décisions, réglages ; Mac et iPhone) | `sources/nova/ecoute/ecran/`, route `/settings/ecoute` |

Écran « Écoute ambiante » (Réglages > Voix Nova, ou menu de la barre « Réglages de l'écoute… ») :
état en direct sur Mac (moteur, file, erreurs, bouton écouter/couper), passages du PC
(`GET /cerveau/v1/ecoute/passages`) avec corrections (texte, « c'était moi », « pour Nova »,
suppression d'un passage ou d'un fait), décisions et engagements (`/v1/ecoute/decisions` : confirmer,
corriger, supprimer) et réglages (`POST /v1/reglages`). Les suppressions partent à la corbeille du PC
(30 jours). Sur Mac, l'écran reçoit le jeton du trousseau par l'écoute (`nova_cerveau_jeton`) ;
sur iPhone, il se saisit dans les réglages vocaux de Nova. Les écrans de l'iPhone lisent les mêmes routes ; seul le Mac écoute.

Fin de réunion (le PC clôt la réunion au premier signal fiable, puis la relit et agit seul) : le Mac
envoie à la fin d'un appel un événement `systeme` sans texte, `meta.fin_appel: true` et
`meta.appli_appel`, sur le même `indices.appareil` que les segments du micro ; chaque segment pris
pendant un événement d'agenda en cours (pas « journée entière ») porte `indices.agenda`
(`titre`, `debut`, `fin`), et `indices.lieu` quand le wifi a un lieu nommé. L'écran a un bouton
« Fin de réunion » (`POST /cerveau/v1/ecoute/fin-reunion`). Les décisions affichent `dit_par`,
`certitude` et, pour le statut `en_attente_condition`, « En attente : <condition> » (« Confirmer »
ne s'y applique pas).

Réglages : tous stockés sur le PC (`GET /cerveau/v1/mac/reglages`), partagés par le Mac et l'iPhone :
`ecoute_autorisee` (coupe tout, même le geste manuel), `pause_jusqu_a` et `plages` (coupent le seul
mode automatique), `wifi_ecoute`, `lieux_exclus` et `applis_exclues` (interdits), `modele_batterie`,
`adressage.seuil_parler`/`seuil_carte` (sensibilité), `conservation_jours`. Le Mac vérifie la date des
réglages toutes les 60 s et les relit aussitôt quand l'écran les change. Facultatif, `~/Library/Application Support/Nova/ecoute.json` :
`{"raccourci": "Alt+Super+KeyE", "modele": "large-v3-v20240930_turbo", "modele_batterie": "hybride",
"lieux": {"SSID": "maison"}}`. Modèles téléchargés une fois dans `~/Library/Application Support/Nova/modeles`
(WhisperKit) et `~/Library/Application Support/FluidAudio` (VAD, locuteurs, Parakeet).
`modele_batterie` du PC (`hybride` par défaut, `parakeet` ou `whisper`) l'emporte sur celui du fichier local.

Jeton du PC : trousseau, service `fr.gadgeurx.nova.ecoute`, compte `cerveau`. Après une installation :

```bash
security add-generic-password -U -s fr.gadgeurx.nova.ecoute -a cerveau -w '<jeton>' \
  -T /Applications/Nova.app/Contents/MacOS/nova-ecoute
```

Mode test (jamais utilisé par l'app) : `nova-ecoute --fichier <audio>` fait passer un fichier par la
même chaîne et envoie les événements avec `meta.test: true` et l'étiquette `test:fichier`.
`nova-ecoute --banc <fichiers>` compare WhisperKit et Parakeet (`NOVA_BANC=whisper|parakeet|hybride`).

Retour à l'app d'avant l'écoute : `~/Applications/Nova-avant-ecoute.app` (copie de la 0.2.23) :

```bash
osascript -e 'tell application id "fr.gadgeurx.nova" to quit'; rm -rf /Applications/Nova.app && ditto ~/Applications/Nova-avant-ecoute.app /Applications/Nova.app && open /Applications/Nova.app
```

## Construire

App Mac (local, signée avec l'identité « Apple Development » de Romain trouvée dans le trousseau) :

```bash
apps/ui/nova/build-desktop.sh            # build release, bundle .app
apps/ui/nova/build-desktop.sh --no-sign  # premier essai sans signature
```

Résultat : `apps/ui/src-tauri/target/release/bundle/macos/Nova.app`. Pour l'installer :
`apps/ui/nova/install-desktop.sh` (ferme Nova, remplace `/Applications/Nova.app`, vérifie la signature,
efface la copie de compilation pour qu'une seule Nova apparaisse, puis relance Nova).

Le build Mac construit aussi `nova-ecoute` (`xcrun swift build`, Xcode 16 ou plus récent). Prérequis du build Mac : Bun 1.4.4 (version de la CI, pour le binaire `hsetup` ;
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

## CLI du fork sur le PC (agent vocal en accès complet)

L'agent vocal en « Accès complet » a besoin de deux corrections du CLI : la politique d'exécution accepte `yolo` pour `voice_agent`, et un outil refusé par la politique ne coupe plus le tour. Le CLI installé est un exécutable Bun qui embarque son JS : remplacer `package-dist` ne change rien, il faut recompiler l'exécutable.

Compiler (Node 24) :

```bash
node scripts/pipeline/release/build-cli-binaries.mjs --targets windows-x64 --version 0.2.22-nova.2 --channel stable
```

La fin du script échoue sur `@img/sharp-win32-x64` absent du Mac, mais `happier.exe` est déjà compilé dans `dist/release-assets/.tmp-cli-binaries/build-*/happier-v0.2.22-nova.2-windows-x64/`. On ne pose que `happier.exe` et `package-dist` ; le reste du dossier de version vient d'une copie de `versions\0.2.22`.

Installé sur DESKTOP-RNU4KGO le 29/11/2026 (0.2.22-nova.2 depuis 19 h 44, qui corrige aussi les tours vocaux restés sans réponse et l'accès complet ramené à lecture seule) :

- `C:\Users\romai\.happier\cli\versions\0.2.22-nova.2` (sha256 de `happier.exe` : `a7238d8932369c9c99821386b5b94df319aba07b112b6dfbc13b8a0287e3c090`) ; `versions\0.2.22-nova.1` reste en place
- `cli\current` est une jonction vers ce dossier, `cli\current.version` contient `0.2.22-nova.2`
- `bin\happier.exe` est un lien physique vers le nouvel exécutable ; l'officiel est gardé en `bin\happier.exe.0.2.22.bak` (et reste dans `versions\0.2.22`)
- variable utilisateur `HAPPIER_CLI_UPDATE_CHECK=0` (coupe la vérification et l'avis de mise à jour). Le CLI n'installe jamais de mise à jour seul : seul `happier self update` ou le bouton de mise à jour de l'app le font. Ne pas les utiliser sur le PC tant que le fork n'est pas fusionné avec l'officiel. Le script du service est régénéré par `service start`, on n'y ajoute donc rien.

Le 09/12/2026 à 20 h 36, `versions\0.2.22-nova.3` reçoit la compilation du Mac qui porte le réglage « Notifications : seulement Nova » (sha256 de `happier.exe` : `e31c396adb6804e6ff91a7cf12f306425e7c43c202484286545a9ca9af6967ab`). Cette installation se fait sur place, et `cli\current` pointe toujours vers `0.2.22-nova.3`. L'ancienne compilation du PC (`26f75c7e…`) est gardée en `*.avant-mac-20261209203508`, à côté de `happier.exe` et de `package-dist`. `service stop/start` ne redémarre que le démon : les sessions déjà ouvertes gardent l'ancien code jusqu'à leur relance.

Les versions `-nova.N` comptent dans l'app comme la version stable de base, donc pas de pastille « Mise à jour du CLI requise ».

Retour arrière vers l'officiel 0.2.22 (PowerShell sur le PC) :

```powershell
$h='C:\Users\romai\.happier'; $c="$h\cli"; & "$h\bin\happier.exe" service stop; Remove-Item "$h\bin\happier.exe"; New-Item -ItemType HardLink -Path "$h\bin\happier.exe" -Target "$c\versions\0.2.22\happier.exe"; cmd /c rmdir "$c\current"; cmd /c mklink /J "$c\current" "$c\versions\0.2.22"; [IO.File]::WriteAllText("$c\current.version","0.2.22`n"); & "$h\bin\happier.exe" service start
```
