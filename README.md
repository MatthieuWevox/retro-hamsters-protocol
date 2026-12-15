# Retro Hamsters · Protocole des adaptateurs

*Different hardware. Same chaos.*

Ce dépôt décrit les échanges qui permettent à différentes générations de matériel de participer à la même partie. Un adaptateur est un programme indépendant qui traduit les commandes et l’affichage d’un ou plusieurs équipements.

**Statut — Proposition V1.** Les interfaces seront vérifiées contre le serveur et le client de référence avant stabilisation. Utiliser les exemples comme support de conception.

## Parcours d’intégration

1. Créer ou rejoindre une partie par l’API HTTP.
2. S’abonner au flux Redis autorisé pour cette instance de partie.
3. Lire l’état complet par HTTP et appliquer les événements suivants dans l’ordre des révisions.
4. Envoyer les commandes du joueur par HTTP et traduire les changements pour chaque équipement.
5. Après une coupure, reprendre depuis un état complet.

## Documentation

- [Interface V1 et cycle de connexion](docs/PROTOCOLE-V1.md)
- [Séquence de synchronisation illustrée](examples/synchronisation.json)
- [Consignes de contribution](AGENTS.md)

Le langage de l’adaptateur et la liaison avec l’appareil sont libres. Un client à faible débit doit pouvoir jouer en utilisant uniquement les états stables.
