# Changelog de Nova (app Mac)

Les versions d'Happier restent dans `apps/ui/CHANGELOG.md` (lu par l'outillage de publication
officiel) ; ce fichier ne suit que ce que le fork ajoute.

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
