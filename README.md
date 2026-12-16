# Retro Hamsters · Protocole 1.0

Un adaptateur relie un ou plusieurs terminaux à une partie. Il envoie les intentions par HTTP, lit les changements sur Redis et garde un état local pour chaque partie. Un écran monochrome peut jouer sans afficher une seule animation.

## Construire son premier adaptateur

1. Lire le [guide V1](docs/PROTOCOLE-V1.md) et demander à l’organisateur les adresses de l’API et de Redis sur le réseau de jeu.
2. Afficher [un état en cours de jeu](examples/etat.json) sur 40 colonnes avec le [petit exemple de projection](tools/screen.mjs). Utiliser la [miniature décodée](examples/terrain.json) pour vérifier son propre lecteur de segments.
3. Rejouer le [scénario de synchronisation](examples/synchronisation.json) sans réseau. Il couvre un doublon, deux événements en attente, un trou et la perte du dernier message.
4. Utiliser [OpenAPI 3.1](schemas/openapi.v1.json) avec son fichier voisin [JSON Schema draft-07](schemas/protocol.v1.json). Les [types TypeScript](schemas/contract.ts) sont facultatifs. Les noms et les bornes sur le fil sont les mêmes quel que soit le langage.

Les exemples sont fictifs. Dans les fichiers pédagogiques, seul le champ `value` d’une étape représente le contenu échangé. Les fichiers [état](examples/etat.json), [action résolue](examples/action.json) et [effet](examples/effet.json) sont directement utilisables comme messages.

## Vérifier hors ligne

Node.js 22.12 ou plus récent et npm suffisent. Après `npm ci`, les vérifications suivantes sont locales.

```sh
npm ci
npm test
npm run validate
npm run validate -- --list
npm run validate -- State examples/etat.json
npm run validate -- GameEvent examples/action.json
```

Le validateur accepte un nom de définition puis un fichier JSON. Il quitte avec le code 1 si le format ou une contrainte vérifiée ne convient pas. Il contrôle notamment les positions, les phases, les segments et la cohérence des révisions. La validité d’une action pendant un tour dépend ensuite de la décision du service de jeu. Utiliser uniquement des données fictives dans les fichiers de travail.

### Essayer une sortie monochrome

Afficher les deux états fictifs avant et après une modification du terrain, sans connexion ni matériel particulier.

```sh
npm run --silent screen
npm run --silent screen -- --after
```

Le [lecteur](tools/screen.mjs) imprime 24 lignes de 40 caractères ASCII. Le cratère doit apparaître au milieu du plateau et le stock `R` de la première équipe passer de 3 à 2. `@` désigne le personnage actif, `#` le sol et les chiffres les autres équipes. `+` signale plusieurs personnages dans la même case. L’acteur reste prioritaire. Les quatre dernières lignes donnent les PV de chaque hamster par numéro, puis le stock de l’équipe. Le suffixe `-` indique une absence. Ce choix de projection est un exemple. Les commandes et les positions utilisent toujours les cellules de la carte originale.

## Comparer à un service de recette

Sur un réseau de confiance, avec un service V1 disponible, `npm run test:live` crée une partie temporaire, s’abonne aux trois canaux et compare les échanges et les plafonds annoncés aux modèles des quinze routes. Le test modifie le terrain, vérifie le changement de tour, une reprise et le refus d’une action en lecture seule. Il ferme les sessions sans enregistrer leurs valeurs privées. La manche vide disparaît suivant le délai normal.

```sh
API_URL=http://127.0.0.1:3100 REDIS_HOST=127.0.0.1 REDIS_PORT=6379 npm run test:live
```

Ces adresses locales sont les valeurs par défaut. Remplacer les hôtes par les adresses fournies si le service se trouve sur une autre machine. Le mot de passe administrateur de Redis n’est jamais nécessaire.

## Faire évoluer le contrat

Modifier [les objets](tools/model.mjs) ou [les opérations](tools/http.mjs), puis lancer `npm run generate` et `npm test`. Le test détecte les fichiers générés périmés et les exemples manquants pour les corps HTTP. Une rupture de compatibilité exige une nouvelle version majeure et une publication séparée. Le [journal de la V1](docs/PROTOCOLE-V1.md#compatibilité) précise les écarts avec la proposition initiale.
