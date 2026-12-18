# Protocole V2 pour les adaptateurs

**Édition 2.2.0.** Le test [de conformité](../checks/live.mjs) compare les seize opérations HTTP et les trois canaux Redis avec les [schémas](../schemas/protocol.v2.json). Les objets du [jeu d’exemples](../examples/echanges.json) sont fictifs.

- [Migrer depuis la V1](#compatibilité)
- [Première connexion](#première-connexion)
- [Opérations HTTP](#opérations-http)
- [Vie d’une partie](#vie-dune-partie)
- [État et commandes](#état-et-commandes)
- [Souffle, recul et minuterie](#souffle-recul-et-minuterie)
- [Sauts et terriers](#sauts-et-terriers)
- [Terrain](#terrain)
- [Redis et révisions](#redis-et-révisions)
- [Resynchronisation](#resynchronisation)
- [Écrans lents ou monochromes](#écrans-lents-ou-monochromes)
- [Erreurs et limites](#erreurs-et-limites)

## Première connexion

Les appareils utilisent le langage et la représentation de leur choix. L’adaptateur garde les accès réseau, envoie les intentions et traduit les réponses. Le serveur décide de chaque résultat, du temps et des places. L’organisateur fournit deux adresses sur un réseau local de confiance. Les ports habituels sont 3100 pour HTTP et 6379 pour Redis. Les transports locaux sont en clair. Restreindre les accès à la salle et utiliser un tunnel chiffré si le réseau l’exige.

1. Faire `POST /api/v2/adapters` avec `{}`. Garder les trois valeurs de la réponse `Adapter` en mémoire dans le processus adaptateur. Le champ `adapterToken` sert aux en-têtes HTTP. Les deux autres servent à `AUTH username redisPassword` dans Redis.
2. Pour créer, faire `POST /api/v2/games` avec `{"name":"Pia"}` et l’en-tête `X-Adapter-Token`. Afficher l’ID et le code au créateur en privé. Pour rejoindre directement, faire `POST /api/v2/games/001234/join` avec `{"name":"Ada","password":"0123"}` et le même type d’en-tête.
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

Les routes ont le préfixe `/api/v2`. Dans le tableau, `G` signifie `/games/{id}`. Utiliser du JSON UTF-8 avec `Content-Type: application/json`. Envoyer `{}` pour `Empty` et aucun corps pour `GET`. Les noms de modèles correspondent à `definitions` dans le [JSON Schema](../schemas/protocol.v2.json). [OpenAPI](../schemas/openapi.v2.json) décrit les méthodes et en-têtes. Les objets refusent les propriétés inconnues.

**A** désigne l’en-tête adaptateur et **S** le jeton individuel. **A + S** exige les deux. **Créateur** désigne la place `host` du lobby. Un spectateur peut lire, se signaler, reprendre sa propre session ou quitter.

| Méthode et route | Autorisation | Corps | Succès |
|---|---|---|---|
| `GET /physics` | Sans jeton | — | 200 [`Physics`](../examples/physique.json) |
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
- Sans le jeton, envoyer un `join` ordinaire avec le code et son pseudo. Une place absente encore vivante donne une réponse 202. La place qui attend a priorité. Afficher « Tu reprendras la place de Pia » avec le nom de `Offer`. Une fois la proposition confirmée, refaire `join` avec les mêmes champs, `confirmSeat` égal à `Offer.seat` et `instanceId` égal à `Offer.instanceId`. Les [exemples](../examples/echanges.json) illustrent les deux requêtes. La proposition ne réserve rien. Une seule confirmation ou reprise gagne la course, les autres obtiennent un refus. Le remplaçant hérite du nom, des personnages et de l’inventaire courant de la place et reçoit un nouveau jeton.
- Si tous les joueurs d’une manche sont absents, elle disparaît après `emptyMs` (600 000 ms), spectateurs compris. Un redémarrage du service efface toutes les parties et sessions. Fermer les flux, revenir à l’accueil avec une explication et réinscrire l’adaptateur si nécessaire.

## État et commandes

Un [instantané](../examples/etat.json) est autonome. Il contient `gameId`, `instanceId`, `version`, `revision`, `serverTime`, `rules`, `settings`, `host`, `order`, `players` et le nombre `spectators`. Par joueur, lire la place, le nom, la couleur, les indicateurs `ready` et `connected`, les personnages et l’inventaire d’équipe. Les jetons et le code restent absents de l’état.

Les dates `serverTime`, `deadline` et `resolutionUntil` sont des entiers en millisecondes depuis l’époque Unix. Les durées suffixées `Ms` sont en millisecondes. Une horloge locale peut estimer le décalage par rapport à `serverTime` à mi-chemin entre envoi et réception d’un signal de présence. Ne jamais prolonger un tour localement. Un instantané de même révision peut contenir des durées actualisées.

| `phase` | Affichage et entrées |
|---|---|
| `lobby` | `turn`, `terrain` et `result` valent `null`. Paramètres et confirmations sont ouverts. |
| `playing` | `turn` indique `id`, `seat`, `hamster`, `wind`, `deadline` et `remainingMs`. Seule la place concernée peut agir. Afficher les secondes arrondies au supérieur, au minimum zéro. |
| `resolving` | Entrées fermées. L’état intègre les effets déjà survenus. Une grenade peut encore exploser. Le serveur fixe `resolutionUntil`, puis décide du tour ou du résultat. |
| `paused` | `pausedSeat` indique la place attendue. Afficher le temps restant figé. |
| `finished` | `result.kind` vaut `winner` avec `seat` et `name`, ou `draw`. Afficher le résultat du serveur à tous, sans réactiver les commandes. |

Hors `playing`, l’échéance du tour vaut `null`. `elapsedMs` compte le temps actif, résolutions comprises. Chaque équipe joue le prochain hamster vivant après celui de son tour précédent, dans l’ordre des `number`, puis revient au premier vivant. Un personnage à 0 PV reste dans les données et ne joue plus. Une place éliminée sort de la rotation. Les numéros restent stables. Un tour dure normalement 60 000 ms. À partir de 1 800 000 ms actifs, chaque début de tour d’équipe enlève simultanément 5 PV à tous les survivants. L’absence de survivant donne une égalité. La reprise d’un tour ne déclenche aucun nouveau retrait.

### Inventaire d’équipe

Sélectionner le lance-roquettes (`rules.defaultWeapon` vaut `rocket`) par défaut. Chaque équipe commence avec le même inventaire.

```json
{"rocket":null,"grenade":null,"pistol":10}
```

Dans `players[].inventory`, `null` signifie illimité. Afficher « ∞ » pour les roquettes et les grenades. Les dix balles du pistolet sont partagées entre tous les hamsters de la place. Chaque tir accepté consomme une balle, même si la cible est manquée. À zéro, désactiver le pistolet. Utiliser le dernier état reçu après chaque action, reconnexion ou remplacement. Un accusé ne change jamais le compteur à lui seul.

### Envoyer une intention

Chaque `Action` contient `turnId` (l’entier `turn.id` courant), `commandId` (de 1 à 64 caractères ASCII parmi lettres, chiffres, point, tiret, soulignement) et `kind`. Choisir un identifiant neuf par intention dans la session, y compris après `resume`. Les champs varient selon `kind`.

| `kind` | Autres champs obligatoires | Conséquence en cas d’acceptation |
|---|---|---|
| `move` | `direction` et `steps` de 1 à `rules.maxSteps` (8 au maximum) | Déplacement partiel possible. Le tour continue si le personnage survit. |
| `jump` | `direction` | Saut vers la gauche ou la droite. Le tour continue si le personnage survit. |
| `rocket` | `direction`, `angle` et `power` | Vent, explosion au contact, souffle et cratère. Fin des entrées. |
| `grenade` | `direction`, `angle` et `power` | Ignore le vent, rebondit, roule puis creuse le terrain en explosant à la fin de la mèche. Fin des entrées. |
| `pistol` | `direction` et `angle` | Ligne droite sans vent. 40 PV et recul de la cible sur contact direct. Fin des entrées. |
| `pass` | Aucun | Rend la main après résolution. |

Toutes les valeurs numériques demandées sont entières. `left` pointe à gauche et `right` à droite. L’angle en degrés est relatif à l’horizontale du côté choisi. Zéro est horizontal, +90 vers le haut et −90 vers le bas. Le centre de départ est `(x, y − floor(rules.height / 2))`. Le vent est un indice signé en unités de jeu, de −8 vers la gauche à +8 vers la droite par défaut. Zéro signifie calme. La puissance en points de jeu est comprise entre 10 et 100. Utiliser les bornes `minPower` et `maxPower` de l’objet choisi dans `rules`.

| Réglage initial dans `rules` | Stock de départ | Contact direct | Rayon d’effet | Rayon du cratère | Rebonds |
|---|---|---|---|---|---|
| `rocket` | `null` | 65 PV | 18 cellules | 11 cellules | — |
| `grenade` | `null` | 55 PV | 15 cellules | 9 cellules | 2 au maximum |
| `pistol` | 10 | 40 PV | — | — | — |

Pour `rocket` et `grenade`, les autres personnages dans le rayon d’effet, alliés et tireur compris, perdent `ceil(damage × (1 − distance / radius))` PV selon la distance entre leur centre et l’impact. Chaque explosion retire les cellules solides à une distance euclidienne du point de détonation inférieure ou égale au rayon du cratère. La roquette utilise `rules.rocket.crater`. La grenade utilise un rayon fixe de 9 cellules. La limite de rebonds `rules.grenade.bounces` est comprise entre 0 et 10. Le serveur transmet les conséquences finales. L’adaptateur peut ignorer toutes les trajectoires.

L’accusé et l’événement peuvent arriver dans les deux ordres. Pour un même jeton logique et une même commande admise au contrôle métier, le même contenu restitue l’accusé ou le refus sans nouvelle mutation. Réutiliser cet identifiant avec un contenu différent produit `COMMAND_CONFLICT`. Une erreur de syntaxe ou d’authentification précède ce contrôle. Un refus ne ferme pas le tour. En cas de doute après coupure, relire l’état et le tour avant toute décision, sans rejouer automatiquement l’intention.

### Souffle, recul et minuterie

Depuis la **2.1**, une lecture facultative de `GET /api/v2/physics` renvoie les [réglages du serveur](../examples/physique.json). Les commandes, `State.rules`, les messages Redis et la valeur `version: 2` gardent leur format. Un terminal V2 peut ignorer cette route. Toujours appliquer chaque nouvel état, même si plusieurs événements décrivent le même tir.

| Arme | Rayon du souffle (`waveRadius`) | Poussée maximale (`push`) | Élévation maximale (`lift`) |
|---|---:|---:|---:|
| Roquette | 9 | 10 | 5 |
| Grenade | 11 | 7 | 3 |

Ces valeurs sont en cellules. La révision 2.1.1 ramène le rayon du souffle de la roquette de 14 à 9 cellules par défaut. Les rayons des dégâts (18) et du cratère (11) restent inchangés. Le souffle se propage en `waveMs` (180 ms). La poussée s’atténue linéairement jusqu’au bord et dépend de la direction depuis le centre de l’explosion. Un rayon nul désactive le souffle de cette arme. Les rayons de dégâts et de creusement sont indépendants. Une balle fait reculer uniquement sa cible dans le sens du tir, jusqu’à `pistol.recoil` (3 cellules à l’horizontale). Un obstacle ou un autre hamster peut limiter ce mouvement. Une projection peut provoquer une chute. Dessiner le mouvement entre la position du dernier état et celle du nouvel état, ou jusqu’à `falls[].from` avant la chute.

**Séquence d’une grenade restée sur la carte**

1. L’accusé désigne la révision du lancer. À cette révision, `actionResolved` donne `kind: "grenade"`, `impact: null`, `changedRows: []`, le terrain intact, des listes de dégâts et de chutes vides et la phase `resolving`. La trajectoire facultative commence au lancer. Ses points sont régulièrement espacés dans le temps, position répétée au repos. Son `durationMs` vaut `fuseMs` (3 000 ms par défaut). Le compte à rebours finit à `state.serverTime + durationMs` de ce premier événement.
2. La grenade peut rebondir sur un hamster, rouler et s’arrêter. À l’échéance, le serveur publie **un second** `actionResolved` de type `grenade`, avec la même origine, l’impact effectif, les lignes creusées, les chutes, les pertes et les nouvelles positions. Le terrain est creusé avant les déplacements dus au souffle et les chutes. Aucun second tir, accusé ni effet de trajectoire. Le contact direct est évalué à cet instant. Des événements de présence peuvent séparer les deux révisions.
3. Les commandes restent fermées jusqu’à la décision du serveur, 580 ms après l’explosion. `resolutionUntil` désigne la fin de la résolution complète. Attendre le nouvel état avant de rendre la main.

Si la grenade sort de la carte, le vol s’arrête sans explosion ni cratère. Pour une roquette ou une balle, le premier rapport contient déjà les conséquences du tir. Un terminal qui se reconnecte pendant une résolution relit `state` et peut afficher simplement « Résolution » jusqu’au tour ou au résultat suivant. Ne jamais fabriquer de dégâts à l’expiration d’un compteur local.

### Sauts et terriers

`rules.burrowChance` est un pourcentage entier de 0 à 100. À la création du terrain, une carte a par défaut 30 % de chances de contenir **un hamster enfermé**. Comme les autres cavités, le terrier est entièrement encodé dans `terrain.rows`. Afficher les espaces vides sous la première couche de sol pour que le joueur voie les parois. Une simple courbe de hauteur masquerait ce hamster.

Le terrier initial laisse assez d’espace au hamster pour ouvrir le plafond depuis sa position de départ avec une roquette verticale (`angle` de 90°, `power` de 100). Le hamster conserve ses 100 PV et le tir termine son tour. Une explosion trop proche, par exemple contre une paroi du terrier, peut toujours le blesser. Pour afficher les conséquences, lire `data.action.damage` et les PV de `data.state.players`.

À son prochain tour, le hamster peut sauter par l’ouverture. Le saut ne consomme aucune munition. `rules.jumpHeight` et `rules.jumpDistance` donnent la hauteur et la portée de référence en cellules, toutes deux de 16 par défaut. Leurs bornes sont respectivement de 1 à 90 et de 1 à 160. Le relief et les obstacles modifient l’arrivée. Lire la position finale dans l’état.

Les [exemples de commandes](../examples/echanges.json) et les messages suivants illustrent cette séquence fictive en duel.

| Révision | Vue du terminal |
|---|---|
| 14 | Le [premier état](../examples/etat.json) montre le hamster de Pia en `(40, 57)`, sous un plafond fermé. |
| 15 | [L’action résolue](../examples/action.json) ouvre le terrier. Le rapport contient `damage: []` et le hamster garde ses 100 PV. Le serveur publie aussi [la trajectoire](../examples/effet.json). |
| 16 à 18 | Ada passe puis la main revient à Pia. Les messages intermédiaires sont omis dans cette illustration. Sur le réseau, un saut de révision exige une [resynchronisation](#resynchronisation). |
| 19 | [Le saut](../examples/saut.json) ramène le hamster à la surface, aux coordonnées `(47, 43)`. Le tour reste ouvert. [Les points du saut](../examples/effet-saut.json) suivent ses pieds. |

Une variante du premier tour figure dans [les échanges fictifs](../examples/echanges.json) sous le modèle `ActionReport`. L’explosion contre la paroi latérale coûte 47 PV au même hamster (`cause` vaut `splash`). Le souffle le décale de 40 à 39 sur l’axe horizontal avant une chute de deux cellules dans le cratère. Cette variante est indépendante des révisions 14 à 19.

La commande de saut n’accepte que les trois champs communs et la direction.

```json
{"kind":"jump","direction":"right","commandId":"pia-05","turnId":3}
```

## Terrain

Les profils `small`, `medium`, `large` et `giant` mesurent respectivement 160 × 90, 240 × 135, 320 × 180 et 480 × 270 cellules. Utiliser `terrain.width` et `height` de l’état. Le thème « Le bureau » n’affecte aucune mesure.

- Origine en haut à gauche, `x` vers la droite et `y` vers le bas. Les indices entiers vont de zéro à la dimension moins un. Pour centrer un point dans un rectangle de pixels, projeter `(x + 0,5, y + 0,5)` puis arrondir au pixel le plus proche.
- Le point d’un personnage est au milieu de ses pieds, dernière ligne occupée incluse. Avec le profil de 7 × 8, il occupe `x − 3` à `x + 3` et `y − 7` à `y`, bornes comprises. La vie initiale est de 100 PV.
- Un pas avance d’une cellule. Le volume entier doit être libre de sol et de personnages vivants. Le moteur peut monter jusqu’à `climb` (3) cellules si le passage vertical et la destination sont libres. Il s’arrête au premier obstacle infranchissable ou après une chute. Une marche sans avancée donne `BLOCKED`.
- La première cellule solide ou le premier personnage vivant sous le volume sert d’appui. Après disparition d’un appui, les chutes se résolvent du bas vers le haut. Le seuil inclusif est de `fallHeights × rules.height`, soit 4 × 8 = 32 cellules. La première perte est `rules.fallDamage` (5 PV), puis autant par demi-hauteur supplémentaire complète. Une descente de 31 cellules ne coûte rien, 32 à 35 coûtent 5 PV et 36 coûtent 10 PV. Mesurer la descente verticale nette des pieds sans compter le sommet du saut ou de la projection. La sortie par le bas élimine le personnage.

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

Dans [l’exemple à taille réelle](../examples/action.json), remplacer les lignes `changedRows` du [terrain initial](../examples/etat.json) par les lignes de même indice de `data.state.terrain.rows`. En cas de doute, reconstruire toutes les lignes. Une graine ou un décor ne permettent pas de retrouver les cratères ou les terriers.

## Redis et révisions

Utiliser une connexion de lecture authentifiée et `SUBSCRIBE` sur les noms exacts. Si la bibliothèque tente une inspection automatique du serveur, désactiver son contrôle `INFO` au démarrage. Les droits se limitent à `PING`, `SUBSCRIBE` et `UNSUBSCRIBE` sur les canaux autorisés. Aucune commande de jeu ne transite par Redis.

| Canal | Modèle | Abonnés et usage |
|---|---|---|
| `rh:game:{instanceId}:events` | `GameEvent` | Toute session présente. Un événement logique par révision, avec état complet. |
| `rh:game:{instanceId}:fx` | `FxEvent` | Toute session présente. Échantillons facultatifs d’une trajectoire, exprimés en cellules. |
| `rh:game:{instanceId}:social` | `SocialEvent` | Joueurs présents uniquement. Réactions et messages temporaires. |

La chaîne entre accolades est remplacée par l’UUID sans accolades. Les autorisations de l’adaptateur reflètent l’union des sessions présentes par partie. Dès le départ de son dernier joueur, il perd `social` pour cette partie. Le départ du dernier lecteur retire aussi les deux autres canaux. Un adaptateur sans aucune session active expire après 15 minutes. Un changement de droits peut fermer une connexion. Rétablir uniquement les abonnements encore autorisés et relire `state`. Quand l’ouverture suit de très près l’admission ou un redémarrage de Redis, patienter brièvement et vérifier l’accès HTTP avant de retenter.

Chaque objet porte `version: 2`, `instanceId` et `revision`. La première révision est 1. La suite progresse de un à chaque changement logique. `GameEvent.data.state` porte les mêmes identifiants. Il contient l’état complet après la transition. Les horloges évoluent entre deux révisions. Les messages facultatifs n’incrémentent jamais la révision.

| `GameEvent.type` | Lecture |
|---|---|
| `created`, `joined` | Création ou arrivée d’un joueur dans le lobby. |
| `playerChanged`, `settingsChanged` | Couleur, disponibilité ou réglages du lobby. Le code reste privé. |
| `presenceChanged` | Entrée d’un observateur, départ, reprise hors pause, changement de créateur ou de session. Revérifier les droits de sortie. |
| `started`, `turnChanged` | Premier tour ou tour suivant, y compris après expiration. |
| `actionResolved` | `data.action` avec place, personnage, origine, type, impact éventuel, indices de lignes modifiées, chutes et dégâts. Lire le stock et les positions dans `data.state.players`. |
| `paused`, `resumed` | Attente d’une place ou reprise du même tour. |
| `finished` | Résultat définitif et entrées closes. |

Au début d’un tour, y compris en cas de pause ou de fin, `data.attrition` peut décrire le retrait collectif et ses conséquences, `data.falls` les chutes associées. Chaque `Damage` donne le nombre de PV effectivement perdus et la cause (`hit`, `splash`, `fall`, `void` ou `suddenDeath`). Une chute vers `null` signifie une sortie.

Un [effet](../examples/effet.json) de type `trajectory` donne `points` et `durationMs`. L’associer à la même révision que l’action et l’ignorer si la vue est déjà plus récente. Quand `data.action.kind` vaut `jump`, les points représentent les **pieds** du hamster pendant le saut (500 ms par défaut). Pour un tir, ils représentent le projectile, rebonds inclus. La détonation différée de la grenade n’a pas de trajectoire associée. Si l’effet manque, dessiner directement l’état reçu.

Le message `social` donne `seat` et `content`. Une émote vaut `hello`, `wow`, `gg` ou `oops`. Le texte comporte de 1 à 120 points de code, sans contrôles ni caractères de formatage. L’afficher comme texte brut.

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

Un affichage de 40 colonnes peut consacrer une ligne au tour, une au stock et le reste à une fenêtre centrée sur la place active. Numéroter les équipes de 1 à 4 et ajouter le numéro stable du personnage, par exemple `2.3`. Pour une vue générale de largeur `C` et hauteur `L`, projeter une cellule en `floor(x × C / width)`, `floor(y × L / height)`. Afficher en priorité l’acteur, puis les autres personnages, puis le terrain. Permettre de consulter la liste des équipes ou de changer de fenêtre quand plusieurs personnages partagent une case. Une interface texte peut proposer marche ou saut à gauche et à droite, choix de l’arme, direction de visée, angle, puissance selon l’objet, confirmation et passe. Le [lecteur hors ligne](../tools/screen.mjs) illustre la remontée d’un hamster sur 40 colonnes.

## Erreurs et limites

Le corps d’un refus est un `Problem`, par exemple `{"version":2,"error":{"code":"NOT_YOUR_TURN","message":"Ce n’est pas ton tour."}}`. Tester le code et traduire le message si nécessaire.

| HTTP | Codes et conduite conseillée |
|---|---|
| 400 | `INVALID_REQUEST` pour une syntaxe, une borne ou un champ incorrect. Corriger la saisie. |
| 401 | `ADAPTER_REQUIRED` demande une nouvelle inscription. `SESSION_INVALID` désigne un jeton inconnu, révoqué ou remplacé. |
| 403 | `BAD_PASSWORD`, `FORBIDDEN` ou `NOT_YOUR_TURN`. Corriger le code ou vérifier rôle, adaptateur et tour. |
| 404 | `GAME_NOT_FOUND` ou `INVALID_REQUEST` pour une route inconnue. |
| 409 | `GAME_FULL`, `NAME_TAKEN`, `COLOR_TAKEN`, `NOT_READY`, `WRONG_PHASE`, `NO_VACANCY`, `SEAT_TAKEN`. Actualiser le lobby ou la proposition. |
| 409 | `SESSION_AWAY` pour une reprise, `STALE_TURN` pour un tour dépassé, `COMMAND_CONFLICT` pour un identifiant réutilisé. |
| 409 | `BLOCKED` si le mouvement est impossible. `NO_AMMO` si le pistolet est vide. Choisir une autre action. |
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

Le contrat V2 est incompatible avec la V1. La [documentation V1](https://github.com/MatthieuWevox/retro-hamsters-protocol/blob/3b7eb7d6e0fa06e668637fc60e07f4b854fc2e4b/docs/PROTOCOLE-V1.md) et les [schémas V1](https://github.com/MatthieuWevox/retro-hamsters-protocol/tree/3b7eb7d6e0fa06e668637fc60e07f4b854fc2e4b/schemas) restent consultables à la révision `3b7eb7d`.

### Passer de 2.1 à 2.2

Les objets JSON, les routes et les canaux restent identiques. Un adaptateur qui redessine le terrain de chaque état peut continuer tel quel. Si le code filtre les changements de terrain sur `kind === "rocket"`, lire désormais `data.action.changedRows` pour les deux explosifs. Mettre à jour aussi les validateurs qui refusaient les lignes modifiées pour une grenade. Seul un rapport avec un impact peut indiquer des lignes modifiées. La liste reste vide si l’explosion ne touche aucune cellule solide.

### Migrer un adaptateur V1

1. Installer ensemble [OpenAPI](../schemas/openapi.v2.json), [JSON Schema](../schemas/protocol.v2.json) et, en TypeScript, [les types](../schemas/contract.ts) avec la racine `RetroHamstersV2`. Les seize opérations HTTP utilisent désormais `/api/v2`.
2. Réinscrire l’adaptateur sur le service V2. Refuser toute enveloppe dont `version` diffère de `2`. Les trois noms de canaux Redis, les rôles, la reprise et la synchronisation sont inchangés. Séparer les caches par version et par instance.
3. Inverser le traitement des stocks du pistolet et du lance-roquettes. Ajouter la grenade illimitée et sélectionner `rules.defaultWeapon` par défaut. Seule une valeur numérique de zéro rend une arme indisponible.
4. Prendre en charge `jump` et `grenade` dans les commandes et les rapports. Utiliser les paramètres de saut, le nombre de rebonds et les limites de puissance du catalogue. Reconstruire tous les segments du terrain pour préserver les cavités fermées.
5. Rejouer les exemples avec `npm test` et `npm run validate`, puis contrôler les échanges sur un service V2 de recette avec `npm run test:live`.

Les schémas ferment les objets. Toute modification incompatible de forme, de type ou d’unité exige une publication majeure distincte.
