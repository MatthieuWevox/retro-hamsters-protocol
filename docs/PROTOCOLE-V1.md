# Protocole V1 pour les adaptateurs

**Édition 1.0.0, vérifiée sur le réseau de recette.** Le test [de conformité](../checks/live.mjs) compare les quinze opérations HTTP et les trois canaux Redis avec les [schémas](../schemas/protocol.v1.json). Les objets du [jeu d’exemples](../examples/echanges.json) sont fictifs.

- [Première connexion](#première-connexion)
- [Opérations HTTP](#opérations-http)
- [Vie d’une partie](#vie-dune-partie)
- [État et commandes](#état-et-commandes)
- [Terrain](#terrain)
- [Redis et révisions](#redis-et-révisions)
- [Resynchronisation](#resynchronisation)
- [Écrans lents ou monochromes](#écrans-lents-ou-monochromes)
- [Erreurs et limites](#erreurs-et-limites)
- [Compatibilité](#compatibilité)

## Première connexion

Les appareils utilisent le langage et la représentation de leur choix. L’adaptateur garde les accès réseau, envoie les intentions et traduit les réponses. Le serveur décide de chaque résultat, du temps et des places. L’organisateur fournit deux adresses sur un réseau local de confiance. Les ports habituels sont 3100 pour HTTP et 6379 pour Redis. Les transports locaux sont en clair. Restreindre les accès à la salle et utiliser un tunnel chiffré si le réseau l’exige.

1. Faire `POST /api/v1/adapters` avec `{}`. Garder les trois valeurs de la réponse `Adapter` en mémoire dans le processus adaptateur. Le champ `adapterToken` sert aux en-têtes HTTP. Les deux autres servent à `AUTH username redisPassword` dans Redis.
2. Pour créer, faire `POST /api/v1/games` avec `{"name":"Pia"}` et l’en-tête `X-Adapter-Token`. Afficher l’ID et le code au créateur en privé. Pour rejoindre directement, faire `POST /api/v1/games/001234/join` avec `{"name":"Ada","password":"0123"}` et le même type d’en-tête.
3. Chaque réponse `Admission` donne une identité de terminal indépendante. Conserver `token` par session, `gameId` et `instanceId` par partie. Le nom, le rôle et la place renvoyés font foi. Un `Offer` demande une confirmation avant cette étape.
4. Démarrer les signaux de présence individuels. S’abonner au canal `events` de l’instance puis lire `GET /state` avec le jeton individuel. Suivre la [procédure de synchronisation](#resynchronisation) à chaque réabonnement. Si Redis tombe, continuer par HTTP.
5. Les joueurs confirment chacun `{"ready":true}` sur `PATCH /me`. Le créateur lance avec `POST /start` et `{}`. Le premier joueur voit son numéro dans `turn.seat` et peut envoyer une commande à `POST /actions`. Une lecture de `state` suffit pour dessiner un premier écran.

| Nom | Représentation | Durée et visibilité |
|---|---|---|
| `gameId` ou `{id}` | Chaîne de 6 chiffres | Adresse courte réutilisable après suppression de la partie. Conserver les zéros. |
| `password` | Chaîne de 4 chiffres | Accès joueur et, en mode privé, spectateur. Visible par le créateur du lobby. Ne pas le convertir en nombre. |
| `instanceId` | UUID v4 en minuscules | Identité d’une création, constante jusqu’à sa suppression. Clé de routage et de déduplication. |
| `seat` | Entier de 1 à 4 ou `null` | Numéro stable d’équipe. Le spectateur n’occupe aucune place. |
| `name` | De 1 à 16 points de code Unicode | Espaces de bord retirés, normalisation NFC, comparaison sans distinction de casse dans le lobby. Pas de caractères de contrôle ou de formatage. |
| `token` | 43 caractères base64url sans remplissage | Session d’une personne. Envoyer `Authorization: Bearer <token>`. Remplacer la valeur après reprise. |
| `adapterToken` | Même alphabet, 43 caractères | Envoyer `X-Adapter-Token: <adapterToken>` pendant les admissions, la reprise et la vérification d’accès. |
| `username` et `redisPassword` | Préfixe `rh_` et 32 chiffres hexadécimaux, puis secret indépendant de 43 caractères | Compte Redis dédié à un seul processus adaptateur. |

Ne mettre aucun de ces secrets dans une URL, une trace, un message de partie, un écran partagé ou un fichier de diagnostic. Un poste qui héberge plusieurs personnes doit séparer leurs sessions. Le code à quatre chiffres convient à une salle contrôlée.

## Opérations HTTP

Les routes ont le préfixe `/api/v1`. Dans le tableau, `G` signifie `/games/{id}`. Utiliser du JSON UTF-8 avec `Content-Type: application/json`. Envoyer `{}` pour `Empty` et aucun corps pour `GET`. Les noms de modèles correspondent à `definitions` dans le [JSON Schema](../schemas/protocol.v1.json). [OpenAPI](../schemas/openapi.v1.json) décrit les méthodes et en-têtes. Les objets refusent les propriétés inconnues.

**A** désigne l’en-tête adaptateur et **S** le jeton individuel. **A + S** exige les deux. **Créateur** désigne la place `host` du lobby. Un spectateur peut lire, se signaler, reprendre sa propre session ou quitter.

| Méthode et route | Autorisation | Corps | Succès |
|---|---|---|---|
| `POST /adapters` | Réseau de jeu | `Empty` | 201 `Adapter` |
| `POST /games` | A | `Create` | 201 `Admission` avec code |
| `POST G/join` | A et code | `Join` | 200 `Admission` ou 202 `Offer` |
| `POST G/spectate` | A et code si privé | `Spectate` | 200 `Admission` de lecture |
| `PATCH G/settings` | S créateur | `EditSettings` | 200 `Ack` |
| `PATCH G/me` | S joueur du lobby | `EditPlayer` | 200 `Ack` |
| `GET G/code` | S créateur | — | 200 `PrivateCode` |
| `POST G/start` | S créateur | `Empty` | 200 `Ack` |
| `POST G/actions` | S joueur actif | `Action` | 200 `ActionAck` |
| `POST G/social` | S joueur avant la fin | `Social` | 200 `Ack` |
| `POST G/heartbeat` | S | `Empty` | 200 `Ack` |
| `POST G/resume` | A + S | `Resume` | 200 `Admission` avec nouveau jeton |
| `POST G/leave` | S | `Empty` | 200 `Ack` |
| `GET G/state` | S | — | 200 `State` |
| `GET G/access` | A + S du même adaptateur | — | 200 `Access` |

`Access` renvoie les identifiants, la révision, le rôle, la place et le pseudo effectifs. Utiliser cette lecture légère pour autoriser le flux d’un terminal. Sur `state`, fournir l’en-tête A en plus de S impose également la vérification de leur lien. Un `Ack` comporte `version`, `instanceId`, `revision` et `serverTime`. `ActionAck` ajoute `turnId` et `commandId`. Seul l’état reçu via `state` ou `events` modifie la vue locale.

## Vie d’une partie

### Lobby

Le premier joueur devient créateur. Les 2 à 4 équipes jouent dans l’ordre d’arrivée publié dans `order`. Une place libérée peut être réutilisée en fin d’ordre dans le lobby. Si le créateur part, la première place restante lui succède et peut relire le code par `GET G/code`. Le départ du dernier joueur détruit le lobby, y compris les sessions spectateur.

Le créateur peut modifier ensemble ou séparément `map`, `hamsters`, `spectators` et `password`. La configuration initiale est `medium`, 3 personnages par équipe, accès `public`. Une modification effective de taille ou d’effectif remet tous les `ready` à faux. `PATCH G/me` accepte `color` et/ou `ready`. Chaque couleur est unique. Palette ordonnée par défaut, rouge `red`, bleu `blue`, vert `green`, blanc `white`, noir `black`, jaune `yellow`, orange `orange`. Le départ demande au moins deux personnes présentes et prêtes, créateur inclus.

Le public rejoint avec `{}` sur `spectate`. En mode `private`, fournir `password`. Le passage au privé ou une modification du code privé invalide les spectateurs existants. Un spectateur peut arriver pendant la manche. Il ne vote pas, ne joue pas, n’envoie ni ne reçoit les messages entre joueurs. Il ne reprend jamais automatiquement une place.

### Présence, pause et remplacement

- Envoyer `heartbeat` toutes les `rules.heartbeatMs` (5 000 ms) **par session**, même en pause ou si Redis est en panne. Les autres opérations ne remplacent pas ce signal. Cesser d’émettre pour le terminal qui disparaît. `leave` est immédiat et définitif pour le jeton.
- Après `absenceMs` (15 000 ms), l’absence produit un départ en lobby ou pour un spectateur. Pour un joueur en manche, `connected` devient faux. La pause intervient quand cette place doit jouer. Une résolution commencée va jusqu’au bout. Si un tour expire exactement au même instant que le constat d’absence, il est déjà consommé.
- En `paused`, conserver `turn.id`, `turn.hamster`, `turn.remainingMs`, `pausedSeat` et `elapsedMs`. Le délai de 15 secondes avant détection se décompte normalement. La pause ne retire aucun PV et n’a pas de limite de deux minutes.
- Avec le jeton encore légitime, utiliser `resume`. L’ancienne valeur cesse de fonctionner. L’adaptateur peut changer. Installer l’admission reçue, se réabonner et recharger l’état. Le serveur ne change pas la place et conserve les commandes déjà traitées.
- `Resume` accepte `{}`. Pour résister à une réponse perdue, générer au préalable un `resumeId` privé de 32 octets aléatoires encodé en base64url sans remplissage. Envoyer cet unique champ dans le corps et conserver sa valeur jusqu’à réception. Seule la répétition exacte avec le même ancien jeton, le même `resumeId` et le même adaptateur peut récupérer la réponse déjà émise, sans nouvelle révision. Cette possibilité prend fin au premier battement confirmé du nouveau jeton, au départ, à la rotation suivante ou dès le constat d’absence. L’ancien jeton reste immédiatement interdit sur toutes les autres opérations. Un nouvel essai de reprise ultérieur exige une nouvelle valeur.
- Sans le jeton, envoyer un `join` ordinaire avec le code et son pseudo. Une place absente encore vivante donne une réponse 202. La place qui attend a priorité. Afficher « Tu reprendras la place de Pia » avec le nom de `Offer`. Une fois la proposition confirmée, refaire `join` avec les mêmes champs, `confirmSeat` égal à `Offer.seat` et `instanceId` égal à `Offer.instanceId`. Les [exemples](../examples/echanges.json) illustrent les deux requêtes. La proposition ne réserve rien. Une seule confirmation ou reprise gagne la course, les autres obtiennent un refus. Le remplaçant hérite du nom de la place et reçoit un nouveau jeton.
- Si tous les joueurs d’une manche sont absents, elle disparaît après `emptyMs` (600 000 ms), spectateurs compris. Un redémarrage du service efface toutes les parties et sessions. Fermer les flux, revenir à l’accueil avec une explication et réinscrire l’adaptateur si nécessaire.

## État et commandes

Un [instantané](../examples/etat.json) est autonome. Il contient `gameId`, `instanceId`, `version`, `revision`, `serverTime`, `rules`, `settings`, `host`, `order`, `players` et le nombre `spectators`. Par joueur, lire la place, le nom, la couleur, les indicateurs `ready` et `connected`, les personnages et l’inventaire d’équipe. Les jetons et le code restent absents de l’état.

Les dates `serverTime`, `deadline` et `resolutionUntil` sont des entiers en millisecondes depuis l’époque Unix. Les durées suffixées `Ms` sont en millisecondes. Une horloge locale peut estimer le décalage par rapport à `serverTime` à mi-chemin entre envoi et réception d’un signal de présence. Ne jamais prolonger un tour localement. Un instantané de même révision peut contenir des durées actualisées.

| `phase` | Affichage et entrées |
|---|---|
| `lobby` | `turn`, `terrain` et `result` valent `null`. Paramètres et confirmations sont ouverts. |
| `playing` | `turn` indique `id`, `seat`, `hamster`, `wind`, `deadline` et `remainingMs`. Seule la place concernée peut agir. Afficher les secondes arrondies au supérieur, au minimum zéro. |
| `resolving` | Entrées fermées. Les effets sont déjà intégrés à l’état. Le serveur fixe `resolutionUntil`, puis décide du tour ou du résultat. |
| `paused` | `pausedSeat` indique la place attendue. Afficher le temps restant figé. |
| `finished` | `result.kind` vaut `winner` avec `seat` et `name`, ou `draw`. Afficher le résultat du serveur à tous, sans réactiver les commandes. |

Hors `playing`, l’échéance du tour vaut `null`. `elapsedMs` compte le temps actif, résolutions comprises. Chaque équipe joue le prochain hamster vivant après celui de son tour précédent, dans l’ordre des `number`, puis revient au premier vivant. Un personnage à 0 PV reste dans les données et ne joue plus. Une place éliminée sort de la rotation. Les numéros restent stables. Un tour dure normalement 60 000 ms. À partir de 1 800 000 ms actifs, chaque début de tour d’équipe enlève simultanément 5 PV à tous les survivants. L’absence de survivant donne une égalité. La reprise d’un tour ne déclenche aucun nouveau retrait.

### Envoyer une intention

Chaque `Action` contient `turnId` (l’entier `turn.id` courant), `commandId` (de 1 à 64 caractères ASCII parmi lettres, chiffres, point, tiret, soulignement) et `kind`. Choisir un identifiant neuf par intention dans la session, y compris après `resume`. Les champs varient selon `kind`.

| `kind` | Autres champs obligatoires | Conséquence en cas d’acceptation |
|---|---|---|
| `move` | `direction` et `steps` de 1 à `rules.maxSteps` (8 au maximum) | Déplacement partiel possible. Le tour continue si le personnage survit. |
| `pistol` | `direction` et `angle` de −90 à 90 | Ligne droite sans vent. 40 PV sur contact direct, stock `null` illimité. Fin des entrées. |
| `rocket` | `direction`, `angle` et `power` de 10 à 100 | Le vent intervient. Une unité du stock commun de 3 est consommée, même en cas de sortie. Fin des entrées. |
| `pass` | Aucun | Rend la main après résolution. |

Toutes les valeurs numériques demandées sont entières. `left` pointe à gauche et `right` à droite. L’angle en degrés est relatif à l’horizontale du côté choisi. Zéro est horizontal, +90 vers le haut et −90 vers le bas. Le centre de départ est `(x, y − floor(rules.height / 2))`. Le vent est un indice signé en unités de jeu, de −8 vers la gauche à +8 vers la droite par défaut. Zéro signifie calme. La puissance est exprimée en points de jeu. Utiliser les bornes `rules.rocket.minPower` et `maxPower` reçues.

Les valeurs d’équilibrage se lisent dans `rules`. Par défaut, l’objet `rocket` retire 65 PV en contact direct. Les autres personnages dans un rayon de 18 cellules, alliés compris, perdent `ceil(65 × (1 − distance / 18))` PV selon la distance entre leur centre et l’impact. Le cratère enlève les cellules solides à distance inférieure ou égale à 11. Le serveur arrondit les points de la trajectoire à la cellule la plus proche, une demi-unité vers la coordonnée supérieure. Il transmet les conséquences finales. Un terminal n’a besoin d’aucun calcul de trajectoire.

L’accusé et l’événement peuvent arriver dans les deux ordres. Pour un même jeton logique et une même commande admise au contrôle métier, le même contenu restitue l’accusé ou le refus sans nouvelle mutation. Réutiliser cet identifiant avec un contenu différent produit `COMMAND_CONFLICT`. Une erreur de syntaxe ou d’authentification précède ce contrôle. Un refus ne ferme pas le tour. En cas de doute après coupure, relire l’état et le tour avant toute décision, sans rejouer automatiquement l’intention.

## Terrain

Les profils `small`, `medium`, `large` et `giant` mesurent respectivement 160 × 90, 240 × 135, 320 × 180 et 480 × 270 cellules. Utiliser `terrain.width` et `height` de l’état. Le thème « Le bureau » n’affecte aucune mesure.

- Origine en haut à gauche, `x` vers la droite et `y` vers le bas. Les indices entiers vont de zéro à la dimension moins un. Pour centrer un point dans un rectangle de pixels, projeter `(x + 0,5, y + 0,5)` puis arrondir au pixel le plus proche.
- Le point d’un personnage est au milieu de ses pieds, dernière ligne occupée incluse. Avec le profil de 7 × 8, il occupe `x − 3` à `x + 3` et `y − 7` à `y`, bornes comprises. La vie initiale est de 100 PV.
- Un pas avance d’une cellule. Le volume entier doit être libre de sol et de personnages vivants. Le moteur peut monter jusqu’à `climb` (3) cellules si le passage vertical et la destination sont libres. Il s’arrête au premier obstacle infranchissable ou après une chute. Une marche sans avancée donne `BLOCKED`.
- La première cellule solide ou le premier personnage vivant sous le volume sert d’appui. Après disparition d’un appui, les chutes se résolvent du bas vers le haut. Jusqu’à 8 cellules de descente, aucun dégât. Ensuite, 5 PV pour chaque tranche complète de 4 cellules supplémentaires. Par exemple, 11 cellules ne coûtent rien, 12 coûtent 5 PV et 16 coûtent 10 PV. La sortie par le bas élimine le personnage.

### Reconstruction ligne par ligne

`rows[y]` contient les segments solides triés de gauche à droite, sans recouvrement. Un segment `[x, longueur]` occupe l’intervalle `[x, x + longueur[`. Tout le reste est vide. Une ligne vide est `[]`. Il y a exactement `height` lignes. Le [petit exemple modifié](../examples/terrain.json) utilise 12 × 6 pour rendre le décodage vérifiable à la main.

```text
pour y de 0 à height − 1
    remplir la ligne de width points
    pour chaque [x, longueur] de rows[y]
        écrire un # de x inclus à x + longueur exclu
```

La ligne `[[0,2],[8,4]]` contient deux cellules solides à gauche et quatre à droite. Après les changements des lignes 2, 3 et 4, la grille se lit ainsi.

```text
............
............
###......###
##......####
####...#####
############
```

Dans [l’exemple à taille réelle](../examples/action.json), remplacer les lignes `changedRows` du [terrain initial](../examples/etat.json) par les lignes de même indice de `data.state.terrain.rows`. En cas de doute, reconstruire toutes les lignes. Une graine ou un décor ne permettent pas de retrouver les cratères.

## Redis et révisions

Utiliser une connexion de lecture authentifiée et `SUBSCRIBE` sur les noms exacts. Si la bibliothèque tente une inspection automatique du serveur, désactiver son contrôle `INFO` au démarrage. Les droits se limitent à `PING`, `SUBSCRIBE` et `UNSUBSCRIBE` sur les canaux autorisés. Aucune commande de jeu ne transite par Redis.

| Canal | Modèle | Abonnés et usage |
|---|---|---|
| `rh:game:{instanceId}:events` | `GameEvent` | Toute session présente. Un événement logique par révision, avec état complet. |
| `rh:game:{instanceId}:fx` | `FxEvent` | Toute session présente. Échantillons facultatifs d’une trajectoire, exprimés en cellules. |
| `rh:game:{instanceId}:social` | `SocialEvent` | Joueurs présents uniquement. Réactions et messages temporaires. |

La chaîne entre accolades est remplacée par l’UUID sans accolades. Les autorisations de l’adaptateur reflètent l’union des sessions présentes par partie. Dès le départ de son dernier joueur, il perd `social` pour cette partie. Le départ du dernier lecteur retire aussi les deux autres canaux. Un adaptateur sans aucune session active expire après 15 minutes. Un changement de droits peut fermer une connexion. Rétablir uniquement les abonnements encore autorisés et relire `state`. Quand l’ouverture suit de très près l’admission ou un redémarrage de Redis, patienter brièvement et vérifier l’accès HTTP avant de retenter.

Chaque objet porte `version: 1`, `instanceId` et `revision`. La première révision est 1. La suite progresse de un à chaque changement logique. `GameEvent.data.state` porte les mêmes identifiants. Il contient l’état complet après la transition. Les horloges évoluent entre deux révisions. Les messages facultatifs n’incrémentent jamais la révision.

| `GameEvent.type` | Lecture |
|---|---|
| `created`, `joined` | Création ou arrivée d’un joueur dans le lobby. |
| `playerChanged`, `settingsChanged` | Couleur, disponibilité ou réglages du lobby. Le code reste privé. |
| `presenceChanged` | Entrée d’un observateur, départ, reprise hors pause, changement de créateur ou de session. Revérifier les droits de sortie. |
| `started`, `turnChanged` | Premier tour ou tour suivant, y compris après expiration. |
| `actionResolved` | `data.action` avec place, personnage, origine, type, impact éventuel, indices de lignes modifiées, chutes et dégâts. Lire le stock et les positions dans `data.state.players`. |
| `paused`, `resumed` | Attente d’une place ou reprise du même tour. |
| `finished` | Résultat définitif et entrées closes. |

Au début d’un tour, y compris en cas de pause ou de fin, `data.attrition` peut décrire le retrait collectif et ses conséquences, `data.falls` les chutes associées. Chaque `Damage` donne le nombre de PV effectivement perdus et la cause (`hit`, `splash`, `fall`, `void` ou `suddenDeath`). Une chute vers `null` signifie une sortie. Un [effet](../examples/effet.json) de type `trajectory` donne `points` et `durationMs`. L’associer à la même révision que l’action, l’ignorer si la vue est déjà plus récente. Le message `social` donne `seat` et `content`. Une émote vaut `hello`, `wow`, `gg` ou `oops`. Le texte comporte de 1 à 120 points de code, sans contrôles ni caractères de formatage. L’afficher comme texte brut.

## Resynchronisation

1. Créer une réplique par `instanceId`. Confirmer l’abonnement, mettre les événements logiques reçus en attente et demander `GET G/state` avec une session autorisée. En mode HTTP seul, lire immédiatement.
2. Installer l’instantané uniquement s’il concerne la bonne instance et ne fait pas reculer la révision. Supprimer du tampon les révisions déjà incluses. Appliquer les suivantes en ordre continu, une seule fois.
3. En fonctionnement normal, ignorer doublons et anciennes révisions. Si la prochaine révision reçue dépasse `courante + 1`, conserver l’écran cohérent et recommencer la lecture. Écarter les effets obsolètes. Après débordement d’une file limitée, demander aussi un instantané.
4. Si `heartbeat.revision` dépasse la révision installée, relire l’état même en l’absence d’autre trafic. C’est ainsi que l’on détecte un dernier événement perdu. Faire de même après chaque réabonnement. L’accusé HTTP peut aussi signaler un retard. Ne jamais additionner ses effets à ceux de l’événement.
5. Une panne de Redis n’indique aucune absence individuelle. Garder les battements HTTP, relire l’état si nécessaire et réessayer progressivement la connexion de lecture. En revanche, `SESSION_AWAY` demande une reprise et `SESSION_INVALID` ferme la session. Si `GAME_NOT_FOUND` revient, effacer l’ancienne partie sans interpréter une réutilisation de son ID comme un retour.

Le [scénario exécutable](../examples/synchronisation.json) commence avec 12 et 13 en attente. L’instantané 12 élimine le doublon et permet d’appliquer 13. Le message 15 sans 14 laisse l’écran à 13 pendant la relecture. L’instantané 15 rétablit la continuité. Un battement à 16 révèle ensuite une perte sans événement ultérieur.

Redis fournit une [livraison au plus une fois](https://redis.io/docs/latest/develop/pubsub/). Consulter également les [ACL](https://redis.io/docs/latest/operate/oss_and_stack/management/security/acl/) et les [recommandations de sécurité](https://redis.io/docs/latest/operate/oss_and_stack/management/security/).

## Écrans lents ou monochromes

Une seule souscription logique par instance suffit pour plusieurs appareils. Vérifier `access` pour chaque lecteur, puis à chaque changement de droits ou perte de continuité. Filtrer les conversations pour les spectateurs, même si d’autres joueurs du même adaptateur les reçoivent. Dissocier les entrées, les signaux de présence et la file de sortie de chaque terminal. Remplacer les images non encore dessinées par la dernière vue complète disponible. Un appareil lent peut ignorer `fx`. Il dispose du même temps de jeu.

Un affichage de 40 colonnes peut consacrer une ligne au tour, une au stock et le reste à une fenêtre centrée sur la place active. Numéroter les équipes de 1 à 4 et ajouter le numéro stable du personnage, par exemple `2.3`. Pour une vue générale de largeur `C` et hauteur `L`, projeter une cellule en `floor(x × C / width)`, `floor(y × L / height)`. Afficher en priorité l’acteur, puis les autres personnages, puis le terrain. Permettre de consulter la liste des équipes ou de changer de fenêtre quand plusieurs personnages partagent une case. Une interface texte peut proposer gauche, droite, direction de visée, angle, objet, puissance, confirmation et passe.

## Erreurs et limites

Le corps d’un refus est un `Problem`, par exemple `{"version":1,"error":{"code":"NOT_YOUR_TURN","message":"Ce n’est pas ton tour."}}`. Tester le code et traduire le message si nécessaire.

| HTTP | Codes et conduite conseillée |
|---|---|
| 400 | `INVALID_REQUEST` pour une syntaxe, une borne ou un champ incorrect. Corriger la saisie. |
| 401 | `ADAPTER_REQUIRED` demande une nouvelle inscription. `SESSION_INVALID` désigne un jeton inconnu, révoqué ou remplacé. |
| 403 | `BAD_PASSWORD`, `FORBIDDEN` ou `NOT_YOUR_TURN`. Corriger le code ou vérifier rôle, adaptateur et tour. |
| 404 | `GAME_NOT_FOUND` ou `INVALID_REQUEST` pour une route inconnue. |
| 409 | `GAME_FULL`, `NAME_TAKEN`, `COLOR_TAKEN`, `NOT_READY`, `WRONG_PHASE`, `NO_VACANCY`, `SEAT_TAKEN`. Actualiser le lobby ou la proposition. |
| 409 | `SESSION_AWAY` pour une reprise, `STALE_TURN` pour un tour dépassé, `COMMAND_CONFLICT` pour un identifiant réutilisé. |
| 409 | `BLOCKED` ou `NO_AMMO`. Choisir une autre action. |
| 413 | `TOO_LARGE` si le corps dépasse 2 048 octets. |
| 429 | `RATE_LIMITED` ou `BUSY`. Ralentir et respecter `Retry-After` lorsqu’il existe. |
| 500, 503 | `INTERNAL` ou `UNAVAILABLE`. Vérifier la disponibilité puis l’état avant toute nouvelle intention. |

Les plafonds s’appliquent par adresse source et par minute. Les machines d’une même passerelle partagent donc leurs compteurs. OpenAPI précise les groupes et leurs limites dans `x-rate-limit-group` et `x-requests-per-minute`.

| Compteur indépendant | Requêtes par minute |
|---|---:|
| Inscription d’un adaptateur | 60 |
| Création d’une partie | 60 |
| `join` | 60 |
| `spectate` | 120 |
| `access` | 12 000 |
| `heartbeat` | 2 400 |
| Autres routes réunies | 2 400 |

Les en-têtes HTTP `X-RateLimit-Limit`, `X-RateLimit-Remaining` et `X-RateLimit-Reset` indiquent le plafond, le nombre de demandes encore possibles et le délai en secondes avant remise à zéro. En cas de réponse 429 avec `Retry-After`, attendre le délai indiqué en secondes avant de retenter une demande dans le même groupe. Continuer les battements des sessions actives même si un autre groupe est saturé.

Une session joueur peut envoyer un message social par seconde. Le service accueille jusqu’à 500 parties, 512 adaptateurs et 128 observateurs par partie. Ces plafonds protègent le réseau local. Ils ne constituent pas une mesure de capacité simultanée garantie.

## Compatibilité

Le contrat HTTP utilise `/api/v1`. Sur Redis, refuser une version majeure différente. Les noms courts des canaux sont stables et les enveloppes transportent `version`. Les schémas ferment les objets, donc une modification incompatible de forme, de type ou d’unité exige une publication majeure distincte.

L’édition 1.0 remplace les extraits provisoires. Les identifiants d’instance sont des UUID v4. L’événement de disponibilité s’appelle `playerChanged` et fournit un état complet. Les accès adaptateur, la proposition de remplacement en deux étapes, le code privé, le contrôle d’accès individuel et les canaux facultatifs ont des modèles vérifiés. Les nombres du catalogue sont les réglages initiaux, le client doit lire les valeurs effectivement annoncées.
