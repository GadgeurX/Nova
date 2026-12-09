# Nova sur Apple Watch, raccourcis Siri et complication

Statut : app montre, intents et complication livrés côté app (branche `apple-watch`, fork Nova).
Plan de sécurité approuvé par Romain ; les routes côté PC (dépôt `nova`) sont en cours. L'amendement
3.6 (dictée vocale, liste des sessions) ajoute des routes : elles exposent elles aussi un point
d'entrée sur Internet.

## 1. Ce que fait la montre

- **Conversation** : la conversation vocale Nova (la coordinatrice courante, celle du registre du PC),
  les 6 derniers messages en bref, et l'état : Nova attend, Nova répond, autorisation demandée,
  nouvelle session en cours.
- **Dicter** : toucher le micro enregistre tout de suite (pas de clavier) ; toucher encore envoie.
  L'audio part au PC, qui le transcrit avec Whisper puis l'envoie. La réponse : la ligne 🔊 en gras
  (touchez-la pour l'entendre sur la montre) et le texte raccourci à 280 caractères. Le clavier et le
  griffonnage restent disponibles, en second. La complication ouvre directement la dictée.
- **Sessions** : le bouton liste montre les sessions actives du compte (titre, machine, état :
  travaille, a fini, attend une permission). En touchant une session : ses 3 derniers messages et le
  même bouton micro pour lui répondre.
- **Nouvelle session** : « Résumer et repartir » (la relève déjà livrée), avec un premier message dicté
  ou sans message.
- **Raccourcis** (montre et iPhone) : « Demander à Nova » (Siri demande le message, envoie, et dit la
  réponse courte si elle arrive en 25 s), « Nouvelle session Nova ». Sur l'iPhone seulement :
  « Jumeler l'Apple Watch avec Nova ».
- **Complication** (circulaire, coin, rectangulaire, en ligne) et carte Smart Stack : état et dernière
  ligne 🔊. Elle lit l'état que la montre a déjà reçu ; elle n'appelle jamais le réseau.
- **Bouton Action** : sur l'Apple Watch Ultra, Réglages > Bouton Action > Raccourci > « Demander à Nova »
  (dictée immédiate par Siri). Sur watchOS 26, le contrôle « Ouvrir Nova » peut aussi y être placé.
  Sur l'iPhone, même chose : bouton Action > Raccourci, ou le contrôle « Ouvrir Nova » (iOS 18).
- **iPhone** : widget d'écran verrouillé (état et dernière ligne 🔊) et contrôle « Ouvrir Nova » pour
  le centre de contrôle, l'écran verrouillé et le bouton Action.

Repris de l'app Apple Watch de Claude (sortie le 1er décembre 2026) : un seul geste pour parler (le
bouton Action ou la complication), l'état visible en permanence (écoute, réfléchit, parle), le bouton
« nouvelle session », une app qui marche sans l'iPhone une fois connectée, et une connexion de la montre
renouvelée périodiquement depuis l'iPhone. Laissé de côté : la liste des conversations (Nova n'en a
qu'une, la coordinatrice) et les cartes d'approbation (voir 3.4, c'est un choix de sécurité).
Ajouté ensuite à la demande de Romain (amendement du 2026-12-09, voir 3.6) : la liste des sessions.

## 2. Architecture retenue : la montre parle directement au PC

```
Apple Watch (Wi-Fi ou cellulaire)                 PC Windows (Nova)
  NovaMontre ── HTTPS, jeton ──> Tailscale Funnel :8443 ──> passerelle /distant/v1 (127.0.0.1)
                                                              └─> CLI happier (session send / wait / history)
                                                              └─> relève existante (coordinatrice/relever)
iPhone (Tailscale actif)
  Jumelage : POST /aiguillage/v1/distant/appareils (tailnet seulement) ─> 2 jetons (iPhone, montre)
  Le jeton de la montre lui est transmis une seule fois par WatchConnectivity, puis l'iPhone ne sert plus.
  Siri sur l'iPhone utilise la même API /distant/v1 avec son propre jeton.
```

Pourquoi la voie directe :

- La montre a sa propre connexion. Elle doit marcher iPhone éteint ou loin, comme l'app de Claude.
- Un relais par l'iPhone (WatchConnectivity) ne marche que si l'iPhone est à portée, réveillé, avec
  Tailscale actif, et watchOS limite le temps d'exécution de l'app iPhone réveillée en arrière-plan.
  Pour une réponse de Nova qui prend 10 à 60 s, ce n'est pas fiable.

Pourquoi il faut un point d'entrée public :

- Tailscale n'existe pas sur watchOS, et le trafic de la montre n'emprunte pas le VPN de l'iPhone
  (même quand elle passe par lui en Bluetooth). La montre ne voit donc jamais `*.ts.net` du tailnet.
- Il faut un point d'entrée joignable depuis Internet. **C'est ce qui demande la validation de Romain.**

Les jetons ne sont jamais dans le code ni dans le dépôt : le PC les crée, l'iPhone les reçoit en
Tailscale, la montre les garde dans son trousseau (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`,
pas de synchronisation iCloud, pas de sauvegarde restaurable ailleurs).

## 3. Plan de sécurité (à valider avant toute modification du PC)

### 3.1 Exposition

- **Tailscale Funnel sur le port 8443 seulement**, et seulement le chemin `/distant/` :
  `tailscale funnel --bg --https=8443 --set-path=/distant http://127.0.0.1:8790/distant`
- Le port 443 (Happier, artefacts, aiguillage) **reste sur le tailnet**. Vérification obligatoire :
  `tailscale funnel status` ne doit lister que `:8443/distant`. Test depuis un téléphone en 4G, Wi-Fi coupé :
  `https://nova.tail9bf1b2.ts.net/` et `/aiguillage/v1/coordinatrice` ne doivent pas répondre ;
  `https://nova.tail9bf1b2.ts.net:8443/distant/v1/conversation` répond 401 sans jeton.
- HTTPS seulement : Funnel relaie le TCP chiffré, le certificat (Let's Encrypt de `ts.net`) est servi
  par le PC. Personne entre la montre et le PC ne voit le contenu, Tailscale non plus.
- Funnel demande l'attribut `funnel` pour ce nœud dans la politique du tailnet (console Tailscale).
- **Coupure d'urgence** : `tailscale funnel --https=8443 off` ferme tout, sans toucher au tailnet.

Alternative écartée : Cloudflare Tunnel. Il ajoute un pare-feu et une deuxième clé à l'entrée, mais
Cloudflare déchiffre le trafic chez lui, et c'est un compte et un service de plus à gérer.

### 3.2 Une passerelle à part, minuscule

- Un processus séparé (ou un second serveur HTTP dans l'aiguillage) qui écoute **uniquement sur
  127.0.0.1:8790** et ne connaît que les routes de la section 4.1. Tout le reste : 404.
- Sessions : la coordinatrice courante, et depuis l'amendement 3.6 les sessions actives du compte
  (lecture et message seulement).
- Aucune route d'approbation, de fichiers, d'artefacts, de machines ni de terminal.
- Corps JSON, 8 Ko au plus, `texte` 2 000 caractères au plus ; sauf les routes `message-vocal` :
  `audio/mp4`, 2 Mo au plus. Les erreurs ne renvoient
  jamais de trace ni de chemin de fichier.

### 3.3 Jetons par appareil

- 32 octets aléatoires (`crypto.randomBytes`), encodés en base64url avec le préfixe `nova_d_`.
- Le PC ne garde que l'empreinte SHA-256, comparée en temps constant, avec : id, nom, création,
  dernier usage, expiration (90 jours), révoqué.
- Création seulement par le tailnet (`POST /aiguillage/v1/distant/appareils`, jamais exposé par Funnel).
  `remplace: true` révoque les jetons précédents du même nom : rejumeler la montre coupe l'ancien jeton.
- Révocation : `DELETE /aiguillage/v1/distant/appareils/<id>` (tailnet), ou supprimer le fichier des
  jetons. Liste : `GET /aiguillage/v1/distant/appareils` (jamais les jetons eux-mêmes).
- Chaque création de jeton déclenche une notification à Romain (le canal de notification existant
  du PC), comme l'e-mail de Claude quand une nouvelle montre se connecte.

### 3.4 Limites et journal

- Par jeton : 60 lectures par minute, 10 messages par minute (vocaux compris), 3 nouvelles sessions
  par heure, et au plus 2 transcriptions Whisper en même temps.
  Au-delà : 429 avec `Retry-After`.
- Par adresse IP (`X-Forwarded-For` posé par Funnel) : 10 échecs d'authentification par minute, puis
  blocage 15 minutes. Plus de 100 échecs en une heure, toutes IP confondues : la passerelle refuse
  tout jusqu'au redémarrage et prévient Romain.
- Journal d'une ligne par requête : date, id d'appareil (jamais le jeton), route, statut, durée, IP.
  Pas le contenu des messages.
- La montre ne peut pas approuver une permission ni répondre à une question de l'agent : l'état
  `bloquee` l'envoie vers l'iPhone ou le Mac. Un jeton volé ne peut donc pas valider une action que
  Nova a jugée sensible.

### 3.5 Risques, honnêtement

| Risque | Conséquence | Probabilité | Parade |
|---|---|---|---|
| Vol du jeton de la montre | Lire la conversation, envoyer des messages à Nova, qui peut lancer des agents sur le PC : **c'est presque le contrôle du PC** | Faible : trousseau, montre verrouillée, jeton jamais affiché | Révocation immédiate, expiration 90 j, journal, pas d'approbation à distance |
| Faille dans la passerelle | Accès plus large que prévu | Faible à moyenne selon le code | Processus séparé, 3 routes, aucune dépendance web lourde, écoute sur 127.0.0.1 |
| Mauvaise configuration Funnel | Happier ou les artefacts exposés sans protection | Moyenne au premier réglage | Port 8443 et chemin `/distant` uniquement, vérification en 4G (3.1) |
| Force brute | Aucune (256 bits) | Nulle | Blocage par IP de toute façon |
| Déni de service | Nova occupée ou PC chargé | Faible | Limites par jeton et par IP, coupure Funnel |
| Nom d'hôte public | Scans automatiques | Certaine (les noms `ts.net` sont déjà dans les journaux de certificats publics) | 401 partout sans jeton, journal |

En clair : ce point d'entrée donne, à qui a le jeton, à peu près le pouvoir de Romain sur Nova.
La protection repose sur le secret du jeton, la petitesse de la passerelle et la révocation rapide.
Si ce niveau ne convient pas, la seule voie sans exposition est le relais par l'iPhone, avec ses
limites (iPhone à portée, Tailscale actif).

### 3.6 Amendement du 2026-12-09 : dictée vocale et liste des sessions

À la demande de Romain, après un premier essai sur la montre :

- **Dictée** : la montre envoie l'audio (AAC, 16 kHz mono, 2 min au plus) ; le PC le transcrit avec
  son Whisper local, puis l'envoie comme un message texte. L'audio n'est ni gardé ni journalisé.
- **Sessions** : le jeton ne donne plus seulement la coordinatrice, mais **toutes les sessions actives
  du compte** : lire leurs derniers messages et leur envoyer un message. Toujours aucune approbation,
  aucun fichier, aucun terminal. Pour qui a le jeton, cela ne change guère le pouvoir réel (Nova pouvait
  déjà lancer des agents partout), mais un message va maintenant droit à une session sans passer par
  Nova.

## 4. Spécification côté PC (dépôt `nova`)

URL publique : `https://nova.tail9bf1b2.ts.net:8443/distant/v1/`. Toutes les routes publiques exigent
`Authorization: Bearer <jeton>`. Erreurs : `{"error": "<message court en français>"}`.

### 4.1 Routes publiques (Funnel)

**`GET /distant/v1/conversation?limite=8&attendre=0`**

- `limite` : 1 à 20 (8 par défaut). `attendre` : 0 à 25 secondes.
- Si l'état est `repond` ou `releve` et `attendre > 0`, la réponse attend que l'état change ou que le
  délai expire (attente longue, pas de sondage côté montre), puis renvoie l'état courant.
- Réponse 200 :

```json
{
  "session": "cmx3mf74v070xw40wn2r7m240",
  "titre": "Nova",
  "etat": "attend",
  "messages": [
    { "id": "m1", "role": "utilisateur", "texte": "Où en est le site ?", "a": 1765190000000 },
    { "id": "m2", "role": "nova", "texte": "Tout est prêt.\n🔊 Tout est prêt.", "a": 1765190005000 }
  ]
}
```

- `session` : la coordinatrice courante (`courante` de `GET /aiguillage/v1/coordinatrice`).
- `messages` : `happier session history <session> --limit <limite × 3> --format compact --json`,
  rôles `user` vers `utilisateur` et `agent` vers `nova`, les autres écartés, les `limite` derniers,
  ordre chronologique, `texte` coupé à 4 000 caractères. `a` = `createdAt` (ms).
- `etat`, dans cet ordre :
  1. `releve` si `releveEnCours` (registre de la coordinatrice) ;
  2. `bloquee` si `happier session status <session> --json` donne `agentState.pendingRequestsCount > 0` ;
  3. `repond` si un tour est en cours : `happier session wait <session> --timeout 1 --json` répond
     `error.code = "timeout"`, **ou** un message a été envoyé par `POST /message` et aucun
     `wait` n'a encore vu la session au repos depuis cet envoi (évite de répondre `attend` juste
     après l'envoi, avant que le tour démarre) ;
  4. sinon `attend`.
- Attente longue : `happier session wait <session> --timeout <attendre> --json` pour `repond`,
  relecture du registre toutes les 2 s pour `releve`.

**`POST /distant/v1/message`** `{"texte": "...", "idClient": "uuid"}`

- 409 `{"error":"relève en cours"}` pendant une relève. 400 si `texte` vide ou trop long.
- `happier session send <session> "<texte>" --json` (sans `--wait`), puis 202 `{"session": "...", "idClient": "..."}`.
- `idClient` : si le même `idClient` a déjà été accepté (garder les 200 derniers), renvoyer 202 sans
  renvoyer le message. La montre réessaie parfois après une coupure réseau.

**`POST /distant/v1/nouvelle-session`** `{"premierMessage": "...", "idClient": "uuid"}` (`premierMessage` facultatif)

- 409 si une relève est déjà en cours. Sinon 202 `{"releve": "en_cours"}` **tout de suite**.
- En arrière-plan : la même fonction que `POST /aiguillage/v1/coordinatrice/relever` avec la session
  courante ; si elle réussit et qu'il y a un `premierMessage`, l'envoyer à `nouvelleSession` comme
  `POST /message`. Pendant ce temps, `GET /conversation` répond `etat: "releve"`.
- Même dédoublonnage par `idClient`.

**`POST /distant/v1/message-vocal`** (corps `audio/mp4`, 2 Mo au plus, en-tête `X-Id-Client: uuid`)

- Transcription Whisper (français), puis exactement comme `POST /message`.
- 202 `{"session": "...", "idClient": "...", "texte": "<transcription>"}` ; la montre affiche `texte`.
- 422 `{"error": "rien entendu"}` si la transcription est vide. 413 au-delà de 2 Mo.
- Même dédoublonnage par `idClient` (renvoyer le `texte` déjà transcrit).

**`GET /distant/v1/sessions`** (amendement 3.6)

- 200 `{"sessions": [{"id": "...", "titre": "...", "machine": "DESKTOP-...", "etat": "attend", "majA": 1765190000000}]}`.
- Sessions actives, non archivées, de toutes les machines du compte (`happier session list --json`),
  les plus récentes d'abord, 30 au plus. `etat` : `repond` (travaille), `bloquee` (attend une
  permission), sinon `attend` (a fini). `titre` et `machine` facultatifs.

**`GET /distant/v1/sessions/<id>?limite=3&attendre=0`** : même forme et même calcul que
`/conversation`, pour cette session. 404 si elle n'est pas dans la liste ci-dessus.

**`POST /distant/v1/sessions/<id>/message`** et **`POST /distant/v1/sessions/<id>/message-vocal`** :
comme `/message` et `/message-vocal`, vers cette session. 404 si elle n'est pas active.

### 4.2 Routes de gestion (tailnet seulement, jamais sur Funnel)

- `POST /aiguillage/v1/distant/appareils` `{"nom": "Apple Watch", "remplace": true}` vers
  201 `{"id": "...", "jeton": "nova_d_...", "urlBase": "https://nova.tail9bf1b2.ts.net:8443/distant/v1/", "expire": 1773000000000}`.
  Le jeton n'est renvoyé qu'ici, une seule fois. `urlBase` vient de la configuration du PC et doit être en HTTPS.
- `GET /aiguillage/v1/distant/appareils` : `[{id, nom, creation, dernierUsage, expire, revoque}]`.
- `DELETE /aiguillage/v1/distant/appareils/<id>` : 204.

### 4.3 Tests d'acceptation sur le PC

```sh
# Sans jeton : 401 partout, 404 hors des routes de 4.1.
curl -i https://nova.tail9bf1b2.ts.net:8443/distant/v1/conversation
curl -i https://nova.tail9bf1b2.ts.net:8443/aiguillage/v1/coordinatrice     # 404, pas 200
# Jumelage (depuis le tailnet), puis lecture et envoi.
J=$(curl -s -XPOST https://nova.tail9bf1b2.ts.net/aiguillage/v1/distant/appareils -d '{"nom":"test","remplace":true}' -H 'content-type: application/json' | jq -r .jeton)
curl -s -H "Authorization: Bearer $J" 'https://nova.tail9bf1b2.ts.net:8443/distant/v1/conversation?limite=3'
curl -s -H "Authorization: Bearer $J" -H 'content-type: application/json' -d '{"texte":"Test montre, réponds OK","idClient":"t1"}' https://nova.tail9bf1b2.ts.net:8443/distant/v1/message
curl -s -H "Authorization: Bearer $J" 'https://nova.tail9bf1b2.ts.net:8443/distant/v1/conversation?attendre=25'
# Même idClient : 202 mais pas de second message dans la conversation.
# Révocation, puis 401.
```

Et depuis un téléphone en 4G (Wi-Fi et Tailscale coupés) : seules les URL `:8443/distant/v1/` répondent.

## 5. Côté app (ce dépôt)

- Sources Swift : `apps/ui/nova/apple` (`swift test` dans ce dossier pour la logique partagée :
  client, lecture des réponses, jumelage, état de la complication).
- Intégration Xcode : `apps/ui/plugins/withNovaAppleWatch.js` (cibles `NovaMontre` et
  `NovaMontreWidget`, intents de l'iPhone) et `withNovaCompanionLiveActivity.js` (widget et contrôle
  de l'iPhone dans l'extension existante). `NOVA_APPLE_WATCH=0` retire la montre et les intents.
- Équipe : WASSA (`64Z6476XJF`), par défaut dans `nova/build-ios.sh device`. C'est elle qui a la clé
  APNs : notifications push et mises à jour de l'activité en direct.
- Identifiants : `fr.gadgeurx.nova` (iPhone, inchangé : même app, pas de QR à rescanner),
  `fr.gadgeurx.nova.NovaCompanionWidget` (widget iPhone, existant), `fr.gadgeurx.nova.watchkitapp`
  (montre), `fr.gadgeurx.nova.watchkitapp.NovaMontreWidget` (complication ; `.complication` est déjà pris chez Apple), groupe d'apps
  `group.fr.gadgeurx.nova` (existant). Tous dérivent de `EXPO_APP_BUNDLE_ID` (`nova/nova.env`).
- Bascule possible un jour vers l'équipe personnelle de Romain (`H9BT79UGLL`) : changer
  `EXPO_APP_BUNDLE_ID` (par exemple `fr.romainallee.nova`) et `NOVA_APPLE_TEAM_ID`. Ce serait une
  nouvelle app (compte à relier de nouveau), et **les notifications push et l'activité en direct
  s'arrêteraient** tant qu'une clé APNs de cette équipe n'est pas créée et installée sur le PC (avec le
  nouveau sujet `<id>`). Une équipe gratuite n'a pas de notifications push du tout.
- Captures sur simulateur : lancer l'app montre avec `-NovaDemo` (conversation d'exemple, sans réseau)
  et `-NovaDemoNouvelleSession`.

## 6. Dépannage : « Nova injoignable »

Sous ce titre, la montre affiche la cause, le code URLSession, l'adresse visée et l'IP que son DNS a
donnée, par exemple `délai dépassé (-1001, nova.tail9bf1b2.ts.net:8443 → 100.127.72.73)`. Une IP en
`100.` est le tailnet ; une IP publique (`176.58.90.x`) est Funnel.

Incident du 2026-12-09 (cause non prouvée par un code d'erreur) :

- La montre n'a **jamais** joint le PC par Funnel. Toutes ses requêtes (10:33 à 10:53, puis 17:20) viennent
  de `100.81.146.32`, l'IP tailnet de l'iPhone : elle passe par le relais de l'iPhone **et son tunnel
  Tailscale**, avec `nova.tail9bf1b2.ts.net` résolu par MagicDNS en `100.127.72.73`.
- De 10:53 à 17:20, aucune requête n'est arrivée, alors que Funnel répondait par Internet et que Safari
  sur l'iPhone ouvrait la même URL en 8443. Lecture probable : le tunnel de l'iPhone était coupé ou en
  veille pendant que la montre visait encore l'adresse tailnet (DNS gardé en cache après l'usage de
  Tailscale), injoignable hors du tunnel.
- Après un redémarrage de la montre, elle a de nouveau joint le PC, **toujours par le tailnet** :
  Tailscale était actif sur l'iPhone, ou s'était reconnecté (VPN à la demande).
- Reste à prouver : le chemin Funnel depuis la montre (iPhone en mode Avion, montre seule en Wi-Fi ou
  en cellulaire, puis lire l'IP dans le journal du PC).

À faire si cela revient : vérifier que Tailscale est connecté sur l'iPhone, sinon redémarrer la
montre. Lire la ligne d'erreur : `→ 100.` désigne le chemin tailnet (tunnel de l'iPhone coupé ou DNS
en cache) ; une IP publique avec `-1001` désigne plutôt le réseau ou le PC. Le journal
`assistant/.nova/distant/acces.log` du PC écrit une ligne par requête, même abandonnée : s'il ne
montre rien, la montre n'atteint pas la passerelle.
