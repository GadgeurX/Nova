# Changelog de Nova (app Mac)

Les versions d'Happier restent dans `apps/ui/CHANGELOG.md` (lu par l'outillage de publication
officiel) ; ce fichier ne suit que ce que le fork ajoute.

## 0.13.1 - 2026-12-12

### Activité en direct (iPhone) : une seule, claire, et qui se termine

- **Le PC décide seul de ce qu'affiche l'Activité en direct** (écran verrouillé et Dynamic Island) :
  il la démarre, la met à jour et la termine par push. L'app ne calcule plus son propre contenu, qui
  affichait comme « en attente » toute session avec des messages non lus, avec le dernier message
  brut.
- **L'app ne garde qu'une activité** : à l'ouverture, elle ferme celles qui s'étaient empilées.
- **Les jetons sont renvoyés au PC à chaque ouverture et retour au premier plan**. Avant, un jeton
  perdu (PC injoignable) ne repartait jamais : depuis le 8 décembre, le PC n'avait plus de jeton de
  mise à jour et créait une nouvelle activité à chaque changement, sans jamais pouvoir la terminer.
- **« Plus à jour »**, en gris, quand le PC n'a pas mis l'activité à jour depuis 5 minutes.

## 0.13.0 - 2026-12-09

### Notifications : seulement Nova

- **Nouveau réglage « Notifications : seulement Nova »** (Réglages › Notifications), activé par
  défaut : sur l'iPhone, la montre et le Mac, seule la conversation Nova notifie. Les fins de tour et
  questions des autres sessions ne notifient plus : elles vous parviennent par Nova et son Surveillant.
- **Les demandes de permission des autres sessions restent notifiées** (choix de Romain).
- La conversation Nova est reconnue par son étiquette `nova-coordinateur` (ou la conversation vocale),
  pas par son identifiant : le filtre suit la nouvelle coordinatrice après chaque « Résumer et
  repartir ». Les sessions déléguées (`assistant\delegations`) ne sont pas Nova.
- Les push partent du CLI du PC : elles ne sont filtrées qu'avec un CLI du PC recompilé
  (`0.2.22-nova.3`, voir `NOVA.md`). Les notifications locales de l'app sont filtrées dès cette
  version.

## 0.12.0 - 2026-12-09

### Nova reparle, même conversation fermée

- **Correctif de la 0.11.1** : les réponses n'étaient lues que si la conversation Nova était ouverte à
  l'écran, car l'app ne recevait pas les nouveaux messages d'une conversation cachée. Le lecteur se
  déclare maintenant consommateur de la conversation Nova tant qu'il tourne.
- **Second correctif de la 0.11.1** : même reçue, la réponse n'était jamais lue. Le lecteur attendait
  le début d'un nouveau tour de Nova, alors que ce tour était souvent déjà terminé quand le message
  arrivait. Il lit maintenant la réponse qui suit le message, dès que Nova n'est plus en train de
  travailler.

### Fin de réunion (contrat du cerveau)

- **Fin d'appel** : quand Teams, FaceTime ou le téléphone raccroche, l'écoute envoie un marqueur sans
  texte (`meta.fin_appel`, même appareil que le micro) ; le PC clôt la réunion à cet instant.
- **Agenda** : chaque segment pris pendant un événement d'agenda en cours (pas « journée entière »)
  porte `indices.agenda` (titre, début, fin) ; le PC clôt la réunion à la fin prévue.
- **Bouton « Fin de réunion »** dans l'écran « Écoute ambiante » : Nova relit la réunion, agit et
  envoie le récapitulatif.
- **Décisions** : qui l'a dit, la certitude, et « En attente : … » pour une décision soumise à une
  condition (remplie par une parole ou un message, pas par « Confirmer »).

## 0.11.1 - 2026-12-09

### Nova reparle

- **La ligne 🔊 de chaque réponse de la conversation Nova est lue sur le Mac**, que le message ait été
  tapé, relayé par le Surveillant ou envoyé d'un autre appareil, pastille et écoute ambiante allumées
  ou non. Avant, seules les réponses aux tours vocaux étaient lues, et les comptes rendus du
  Surveillant seulement avec la pastille allumée : depuis l'écoute ambiante, Nova restait muette.
- **Silence pendant une réunion** (réunion de l'agenda en cours, ou appel capté) : la réponse reste
  affichée.
- Une dictée qui n'a pas reçu sa réponse à temps la laisse lire à l'arrivée ; une rafale de messages
  n'est lue qu'une fois.
- Une voix Apple qui échoue est écrite dans le journal vocal, sans repli sur Kokoro.

## 0.11.0 - 2026-12-09

### Voix de Nova

- **Réglage « Voix de Nova »** (Réglages > Voix > Voix Nova) : Automatique, Kokoro (PC) ou une voix
  système française installée, Premium en tête, avec un bouton « Écouter un essai ».
- **Voix Premium par défaut** quand elle est installée (Daniel Premium sur ce Mac), en synthèse
  Apple sur l'appareil (AVSpeechSynthesizer) ; sinon, ou si la voix choisie disparaît, Kokoro.
- Mac par le pont natif de l'app ; iPhone par expo-speech (à installer avec la prochaine build iPhone).
- Inchangé : couper la réponse en parlant, et l'écoute ambiante prévenue que Nova parle (pas d'écho).

## 0.10.1 - 2026-12-09

- **Écran « Écoute ambiante » sans saisie de jeton sur Mac** : l'écoute, seule autorisée à lire le
  jeton du cerveau dans le trousseau, le transmet à l'app en mémoire (jamais écrit ni journalisé).
  Un jeton saisi dans les réglages vocaux ne sert plus que si le trousseau n'en a pas.
- Libellés de l'écran au vouvoiement, dans toutes les langues.

## 0.10.0 - 2026-12-09

### Écran « Écoute ambiante » (Mac et iPhone)

- **Voir** : sur Mac, l'état en direct de l'écoute (active ou non et pourquoi, moteur, passages en
  attente d'envoi, erreurs) avec un bouton écouter/couper ; partout, les derniers passages transcrits
  avec la date, le locuteur et les faits tirés.
- **Corriger** : modifier un texte, « c'était moi » / « ce n'était pas moi » (seules ces confirmations
  nourrissent l'empreinte vocale, côté PC), « c'était pour Nova », supprimer un passage ou un fait.
- **Décisions** : décisions et engagements tirés des conversations, avec la date, la citation source
  et la certitude (« aurait été décidé » quand elle est incertaine) ; confirmer, corriger, supprimer.
- **Réglages** partagés via le PC : marche, pause (15 min, 1 h, 2 h, jusqu'à demain 8 h), plages
  horaires, mode batterie (hybride, Parakeet, Whisper), sensibilité du déclenchement, réseaux wifi
  d'écoute et exclus, applis exclues, durée de conservation.
- L'écoute du Mac applique pause, plages, applis et lieux exclus ; un réglage changé sur l'écran est
  appliqué tout de suite, un réglage changé ailleurs en moins d'une minute.
- Entrée « Réglages de l'écoute… » dans le menu de la barre des menus.

## 0.9.1 - 2026-12-08

- **Envoi des calendriers vérifié** : la réponse du PC (`{"ok": true, "calendriers": N}`) doit
  confirmer le nombre envoyé ; sinon c'est noté au journal et la liste repart à l'heure suivante.

## 0.9.0 - 2026-12-08

### Exécuteur d'actions : tous les calendriers

- **Nova écrit dans tous les calendriers modifiables de Romain**, pas seulement dans un calendrier
  par défaut : le PC désigne le calendrier par son nom, par `Nom (Source)` ou par son identifiant.
  Même chose pour les listes de rappels.
- **Repli sans nom : « R & A »** (iCloud, jamais Google) pour les événements, « Rappels » pour les
  rappels. Le résultat de `creer_evenement` et `creer_rappel` donne le calendrier (ou la liste) et
  sa source, pour que la confirmation dise où l'élément a été ajouté.
- **Nom ambigu** (deux calendriers du même nom) : échec explicite qui cite les candidats sous la
  forme `Nom (Source)`, pour que le PC demande lequel à Romain.
- **Liste des calendriers envoyée au PC** (`POST /v1/mac/calendriers`, au démarrage puis toutes
  les heures, seulement quand elle change) : identifiant, titre, source, type (`evenement` ou
  `rappel`) et repli. Un 404 est toléré tant que le PC ne sert pas la route.

## 0.8.0 - 2026-12-08

### Écoute

- **Un geste manuel l'emporte sur le mode auto jusqu'au prochain changement de réseau** (Option-
  Commande-E, menu, « Nova, arrête d'écouter ») : la première lecture du wifi après un lancement,
  ou une lecture vide passagère, ne l'annule plus ; seul un autre réseau ramène le mode auto.
- **L'écoute reprend seule après une installation ou un lancement de l'app** : le geste manuel et
  le réseau où il a été fait sont gardés dans `~/Library/Application Support/Nova/ecoute-politique.json`.
- **Réveil du modèle de tri** : l'adressage attend son avis 15 s quand le serveur dort (il le dit
  sur `/props` sans se réveiller), 8 s sinon ; au-delà, les indices rapides décident seuls.
- Deux démarrages simultanés de l'écoute (au lancement, pendant le chargement des modèles)
  ouvraient deux captures du micro ; un seul démarrage à la fois.

## 0.7.0 - 2026-12-08

### Doute : un petit son, puis Romain confirme à voix haute

- **Plus de carte flottante sur le Mac.** Quand l'adressage doute (score entre `seuil_carte` et
  `seuil_parler`, ou scène sensible), Nova joue un petit son bref et doux (une note, jamais une
  voix ; réglage `son_doute`, silence si `false`), puis écoute pendant `ecoute_doute_s` secondes
  (5 par défaut), deux réglages lus dans `adressage` de `GET /v1/mac/reglages`.
- **La phrase suivante de Romain décide** (empreinte vocale à partir de 1,5 s ; une réponse plus
  courte, trop brève pour une empreinte fiable, compte si elle vient de la même voix que la
  question). Le journal local dit pourquoi un doute est abandonné. Elle confirme si elle
  contient le vocatif « Nova », si c'est un acquiescement court (oui, ouais, vas-y, go, d'accord,
  s'il te plaît..., en français ou en anglais courant) ou si elle reformule la même demande (mots
  en commun, ou nouvelle demande que le modèle local juge adressée à Nova). Nova traite alors la
  question en doute, avec la reformulation si elle précise, et répond à voix haute. Sinon (phrase
  sans rapport, refus, autre voix, rien dit), Nova abandonne sans rien dire.
- **Journal** : la décision du doute reste `carte` ; une confirmation envoie une seconde décision
  `parler` avec `declencheur: "confirmation"` et `indices.doute_id`.
- **« Questions en attente »** dans la surface vocale de l'app (Mac et iPhone) : les doutes que
  Romain n'a pas confirmés, lus sur `GET /cerveau/v1/adressage/en-attente`. « Répondre » envoie la
  question à la conversation Nova et `POST /cerveau/adressage/<id>/oui` ; « Ignorer » envoie `/non`.
  Le jeton du cerveau se saisit une fois par appareil dans les réglages Nova (trousseau sur
  l'iPhone). Liste relue à l'affichage et au retour dans l'app.

## 0.6.0 - 2026-12-08

### Mémoire

- **Modèles de l'écoute déchargés quand elle est coupée** (hors wifi déclaré, pause à la main,
  « Nova, arrête d'écouter ») : VAD, diarisation FluidAudio et transcription (WhisperKit ou
  Parakeet) ne sont plus chargés au lancement mais au démarrage de l'écoute, et rendus à la mémoire
  une fois la dernière parole transcrite. Reprise de l'écoute : le temps de recharger les modèles.
- **Le modèle local n'est plus appelé que pour une phrase vraiment candidate** : voix de Romain
  confirmée par son empreinte, aucune autre voix récente, pause présente, forme de demande déjà
  probable. Sinon les indices rapides tranchent seuls (au mieux un doute). Le serveur de tri peut
  donc s'endormir.
- Serveurs llama du Mac (agents launchd, hors dépôt) : tri sur 8890 avec contexte 8192,
  `--cache-ram 256` et mise en veille après 60 s ; embeddings sur 8891 mis en veille après 60 s.
- Le journal local de l'adressage donne la similarité avec la voix de Romain (jamais le texte).

## 0.5.0 - 2026-12-08

### Adressage sans « Nova » (phase 6, Mac)

- **Chaque phrase de Romain captée par l'écoute est classée en local** : `parler` (sûr : elle part
  à la conversation Nova comme une dictée, et la ligne 🔊 de la réponse est lue à voix haute),
  `carte` (doute : carte silencieuse « Vous me parliez ? » avec la phrase, boutons « Répondre » et
  « Ignorer », jamais de son), ou `rien`. En cas de doute, Nova affiche, il ne parle pas.
- **Indices combinés en un score de 0 à 1** : qui parle (empreinte FluidAudio du tour comparée à
  celle de Romain, `GET /v1/mac/romain`), autre voix active dans les secondes précédentes (fait
  fortement baisser le score), forme de question ou de demande, pause qui attend une réponse,
  échange en cours avec Nova, contenu jugé par le modèle local du Mac (llama-server, réponse JSON
  contrainte, appelé seulement si les indices rapides ne tranchent pas), scène (`reunion`, `appel`,
  `media` ou son système : au mieux une carte sauf score très haut). Aucun token distant.
- **Sans empreinte de Romain** (404 du PC) : locuteur incertain, donc au mieux une carte.
- **« Nova » reste un déclencheur explicite** : vocatif en début ou en fin de phrase (variantes de
  transcription comprises, « no va », « dis Nova »...). Dit par une voix qui n'est pas celle de
  Romain, ou venant du son d'un appel, il ne donne qu'une carte. « Nova, arrête d'écouter » marche
  toujours.
- **Seuils réglables** depuis le PC (`adressage` dans `GET /v1/mac/reglages`, relus toutes les
  10 minutes) ; empreinte de Romain relue au même rythme.
- **Journal** : chaque `parler` et `carte`, et chaque `rien` qui avait une forme de demande ou une
  pause, part par lots au PC (`POST /v1/adressage`) avec ses indices et sa latence. Les boutons de
  la carte envoient le retour de Romain (`/cerveau/adressage/<id>/oui` ou `/non`) ; « Répondre »
  envoie aussi la phrase à Nova.
- **La voix de Nova n'est jamais prise pour une parole** : pendant sa lecture et 600 ms après, les
  segments du micro partent avec `meta.voix_nova: true` (le PC les ignore) et ne sont jamais
  classés ; second filet, une phrase faite à 80 % des mots que Nova vient de dire est marquée de même.
- **Dictées marquées de façon fiable** : la dictée et la voix de Nova sont gardées comme plages de
  temps et chaque tour est jugé sur le moment où il a été dit, plus sur celui où il est transcrit
  (un retard de transcription pouvait faire perdre la marque `dictee`). Une dictée envoie son
  empreinte dès 1 s de parole (1,5 s avant). Le journal de l'écoute note le début et la fin de
  chaque dictée. Mode test : `NOVA_SANS_PC=1 nova-ecoute --fichier <audio>` affiche les décisions
  sans trousseau ni envoi.

## 0.4.0 - 2026-12-07

### Exécuteur d'actions (phase 4, Mac)

- **Le Mac exécute ce que le PC décide** : toutes les 30 s, `nova-ecoute` lit les actions prêtes
  (`GET /v1/mac/actions`), les exécute dans l'ordre et acquitte chacune
  (`POST /v1/mac/actions/<id>`). Tourne avec l'app, que l'écoute soit coupée ou non. Un 404 (route
  pas encore servie par le PC) est noté une fois au journal, sans arrêt.
- **Rappels et Agenda par EventKit** : `creer_rappel` (échéance date ou date-heure, alarme à
  l'heure dite), `clore_rappel`, `supprimer_rappel`, `creer_evenement` (1 h par défaut, journée
  entière si demandé), `supprimer_evenement`. Sans nom, toujours la source iCloud, jamais Google :
  le calendrier « Calendrier » ou « Calendar », sinon le premier modifiable ; la liste « Rappels ».
  Une liste ou un calendrier nommé mais introuvable donne un échec qui cite les noms disponibles
  et leur source.
- **Notes par Apple Events** : `creer_note` (titre en gras en première ligne, dossier créé s'il
  manque), `completer_note` (ajout à la fin, jamais de réécriture ; refusé sur une note verrouillée
  ou avec pièces jointes, que la réécriture du corps perdrait), `retirer_ajout` (retire exactement
  le dernier ajout identique, sinon échec explicite), `supprimer_note`.
- **Jamais deux fois** : journal local `actions-faites.json` ; une action est inscrite avant d'être
  exécutée, donc une action interrompue par un plantage est acquittée en échec explicite au lieu
  d'être refaite, et un acquittement perdu est renvoyé à l'identique.
- **Index des notes** : au démarrage puis toutes les heures, `POST /v1/mac/notes` avec l'index en
  lecture seule des notes de tous les comptes (identifiant, compte, dossier, titre, 500 premiers
  caractères, date de modification), corbeille exclue.
- **Mode test local** : `nova-ecoute --actions <fichier.json>`. Le fichier
  `~/Library/Application Support/Nova/actions-test.json` lu par le service n'existe que dans un
  build d'essai (`NOVA_ECOUTE_TEST=1 nova/build-desktop.sh`), jamais dans l'app installée.
- **Nouvelles autorisations**, demandées au premier usage : Rappels (accès complet), Calendrier
  (accès complet, déjà demandé pour l'écoute), automatisation de Notes. Une autorisation qui
  attend un clic ne bloque rien : la demande s'affiche une fois, l'action est acquittée en échec
  explicite (« autorisation Rappels à accorder dans Réglages ») et les suivantes continuent.

## 0.3.0 - 2026-12-07

### Écoute ambiante, phase 1 (Mac)

- **Écoute continue sur le Mac** : le micro (intégré de préférence, pour ne jamais faire passer des
  AirPods en mode appel) est transcrit en local. Les silences ne sont jamais transcrits (VAD Silero).
- **Transcription locale** : WhisperKit `large-v3-turbo` en français avec la consigne de vocabulaire
  du PC sur secteur ; sur batterie, Parakeet TDT v3 (bien plus léger), repris par Whisper quand il
  sort autre chose que du français. Rien n'est envoyé à un modèle
  distant et aucun fichier audio n'est jamais écrit.
- **Locuteurs** : identifiant local stable dans une session d'écoute et empreinte vocale (256 floats)
  pour chaque tour d'au moins 1,5 s ; le PC fait le regroupement global.
- **Scène** classée en local (`appel`, `reunion`, `adresse_nova`, `reflexion`, `media`, `bruit`,
  `vie_courante`) avec une confiance, et des étiquettes `famille:valeur` (sons, wifi, appli d'appel,
  alimentation...).
- **Appels** : audio de l'appli d'appel (Teams, Zoom, FaceTime, WhatsApp, navigateurs) par Core Audio
  process tap, et annulation d'écho sur le micro pendant l'appel.
- **Envoi au PC** : texte seulement, par lots toutes les 10 s, file d'attente SQLite locale rejouée
  dans l'ordre si le PC est injoignable. Jeton dans le trousseau macOS.
- **Interrupteur** : case « Écoute ambiante » dans le menu de la barre, raccourci Option-Commande-E,
  commande vocale « Nova, arrête d'écouter ». Icône de barre de menus avec un point et point rouge
  sur le pet tant que l'écoute tourne.
- **Wifi** : l'écoute ne démarre seule que sur les réseaux déclarés au PC ; ailleurs, à la main.
