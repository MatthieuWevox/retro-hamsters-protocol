# Protocole V1 pour les adaptateurs

**Statut — Proposition en cours de conception.** Le contrat définitif sera accompagné de schémas, d’exemples complets et de tests de conformité. Les noms de champs de l’exemple de synchronisation sont provisoires.

## Connexion

Un adaptateur traduit les entrées de chaque appareil en requêtes HTTP et les événements de la partie en écrans adaptés au matériel. Le serveur calcule le résultat. Un seul adaptateur peut desservir plusieurs appareils, joueurs et parties simultanément.

- L’ID de partie `{id}` est une chaîne de six chiffres. Le mot de passe est une chaîne de quatre chiffres. Préserver les zéros en tête.
- Pour jouer, transmettre ID, mot de passe et pseudo. Pour observer, l’ID suffit en mode public. Le mode privé exige aussi le mot de passe. Un spectateur ne peut participer à aucune action.
- Séparer la session individuelle du joueur, sa place dans l’équipe et l’instance de partie. Après une reprise, afficher la place et le pseudo effectivement retournés par le serveur.
- Afficher un numéro par équipe, en complément de la couleur. Conserver les numéros des hamsters lorsque l’un d’eux quitte la rotation. Les clients peuvent ignorer les animations.

## Routes HTTP envisagées

| Opération | Rôle |
|---|---|
| `POST /api/v1/games` | Créer avec un pseudo. Retour privé du code, de la place et de la session. |
| `POST /api/v1/games/{id}/join` | Rejoindre le lobby ou reprendre une place. Indiquer clairement le pseudo et la place effectivement attribués. |
| `POST /api/v1/games/{id}/spectate` | Vérifier le mode d’accès et créer une session de lecture seule. |
| `PATCH /api/v1/games/{id}/settings` | Réglages du créateur, y compris le code. |
| `PATCH /api/v1/games/{id}/me` | Sélection de couleur et confirmation de disponibilité. |
| `POST /api/v1/games/{id}/start` | Vérifier les droits, l’effectif et les confirmations côté serveur. |
| `POST /api/v1/games/{id}/actions` | Valider une action pour la session, la place et le tour actifs. |
| `POST /api/v1/games/{id}/heartbeat` | Confirmer la présence d’une session individuelle. |
| `POST /api/v1/games/{id}/resume` | Reprendre une session encore légitime et renouveler son accès. |
| `POST /api/v1/games/{id}/leave` | Quitter et appliquer la règle de lobby ou de manche. |
| `GET /api/v1/games/{id}/state` | Lire un instantané complet, cohérent et autorisé. |

### État et événements

- Le code à 6 chiffres sert à trouver la partie. Utiliser aussi un identifiant interne unique par création pour distinguer deux parties réutilisant le même code. Une session associe un rôle, un adaptateur et éventuellement une place. Le serveur déduit l’identité de la session.
- L’état inclut la version du protocole, l’instance de partie, sa révision, la phase, les règles résolues, les joueurs, couleurs, disponibilités, connexions, rôles publics, hamsters, inventaires, terrain courant, vent, ordre, tour, échéance, heure serveur, pause, place attendue et résultat éventuel. Exclure codes d’accès, secrets et jetons d’autrui.
- Décrire explicitement origine des coordonnées, directions, unités, arrondis, limites, cellules solides et vides, dimensions des personnages et conditions de déplacement. Fournir un encodage par segments horizontaux, un petit terrain d’exemple et sa reconstruction attendue. La graine seule ne suffit pas après modification du terrain.
- Sur `rh:game:{instanceId}:events`, publier un événement logique par révision avec type, révision, identifiant d’instance et données. Donner aux animations et messages facultatifs des canaux séparés. Une action résolue doit livrer toutes les conséquences utiles, dont les modifications du terrain. Les notes sur les pertes et les droits s’appuient sur les références Redis [Pub/Sub](https://redis.io/docs/latest/develop/pubsub/), [ACL](https://redis.io/docs/latest/operate/oss_and_stack/management/security/acl/) et [modèle de sécurité](https://redis.io/docs/latest/operate/oss_and_stack/management/security/).
- Pour chaque action, utiliser `commandId`, `turnId` et une session authentifiée. Horloge serveur, contrôle de la phase et de la propriété de la place. Dédupliquer les répétitions d’une même commande et refuser le même identifiant réutilisé avec un contenu différent. Ne jamais réémettre aveuglément une commande après une coupure.
- Réponse HTTP et événement Redis peuvent arriver dans les deux ordres. L’accusé de réception ne doit pas appliquer une seconde fois la modification. Les commandes refusées produisent un motif exploitable et n’altèrent pas la partie.

### Resynchronisation

1. Après admission, s’abonner au canal autorisé, attendre la confirmation et conserver temporairement les événements reçus.
2. Charger `GET /state` et installer la révision reçue. Écarter les événements plus anciens ou déjà inclus, puis appliquer les suivants dans l’ordre.
3. En cas de trou dans les révisions ou de réabonnement, recommencer. Comparer aussi la révision renvoyée par le signal de présence pour détecter la perte du dernier événement, même sans autre activité.
4. Si l’adaptateur sert plusieurs joueurs, mutualiser l’abonnement public de la partie tout en maintenant des sessions et des sorties distinctes.

### Accès en salle

Limiter la diffusion au réseau local du test. Donner à chaque adaptateur autorisé un accès Redis en lecture restreint aux canaux de ses parties. Actualiser et révoquer ces droits lors des entrées, sorties et nettoyages. Les données privées restent sur l’API authentifiée. La simple connaissance de l’ID d’un lobby privé ne doit ouvrir ni son état HTTP ni son flux Redis. Prévoir des identifiants distincts, un réseau contrôlé et des limites de taille et de fréquence. Ne jamais consigner les mots de passe ou les jetons.

## Exemple de lecture

Le [scénario JSON](../examples/synchronisation.json) illustre la gestion des révisions. Les états et événements sont des extraits de test. L’adaptateur confirme l’abonnement puis lance la lecture HTTP. Entre-temps il reçoit les révisions 12 et 13. L’instantané couvre déjà la 12. Seule la 13 est appliquée. La révision 15 arrive ensuite sans la 14. Garder le dernier état cohérent à l’écran et recharger l’état. Le nouvel instantané couvre la 15.

Ce scénario peut servir de premier test local avant de disposer d’un serveur. Pour un équipement lent, maintenir l’état à jour dans l’adaptateur et remplacer les rafraîchissements en attente par l’écran complet le plus récent.
