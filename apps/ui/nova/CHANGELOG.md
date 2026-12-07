# Changelog de Nova (app Mac)

Les versions d'Happier restent dans `apps/ui/CHANGELOG.md` (lu par l'outillage de publication
officiel) ; ce fichier ne suit que ce que le fork ajoute.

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
