# Retro Hamsters · Protocole 2.2

Un adaptateur relie un ou plusieurs terminaux à une partie. Il envoie les intentions par HTTP, lit les changements sur Redis et garde un état local pour chaque partie. Un écran monochrome peut jouer sans afficher une seule animation.

**Tu as déjà un adaptateur V1 ?** Consulte la [migration vers la V2](docs/PROTOCOLE-V2.md#compatibilité) avant de le connecter. Les inventaires, les règles et les actions changent. La V2 utilise `/api/v2` et garde les noms des canaux Redis.

**Nouveauté 2.2** — La grenade creuse le terrain à la détonation. Son premier rapport laisse le terrain intact. Au second, remplacer les lignes indiquées par `changedRows` à partir de `data.state.terrain.rows`, ou redessiner tout le terrain. Les deux rapports figurent dans [les exemples](examples/echanges.json). Le [guide de physique](docs/PROTOCOLE-V2.md#souffle-recul-et-minuterie) explique la mèche, le souffle, le recul et les chutes. La lecture de [`GET /api/v2/physics`](examples/physique.json) est facultative.

## Construire son premier adaptateur

1. Lire le [guide V2](docs/PROTOCOLE-V2.md) et demander à l’organisateur les adresses de l’API et de Redis sur le réseau de jeu.
2. Afficher [un état en cours de jeu](examples/etat.json) sur 40 colonnes avec le [petit exemple de projection](tools/screen.mjs). Utiliser la [miniature décodée](examples/terrain.json) pour vérifier son propre lecteur de segments.
3. Rejouer le [scénario de synchronisation](examples/synchronisation.json) sans réseau. Il couvre un doublon, deux événements en attente, un trou et la perte du dernier message.
4. Utiliser [OpenAPI 3.1](schemas/openapi.v2.json) avec son fichier voisin [JSON Schema draft-07](schemas/protocol.v2.json). Les [types TypeScript](schemas/contract.ts) sont facultatifs. Les noms et les bornes sur le fil sont les mêmes quel que soit le langage.

Les exemples sont fictifs. Dans les fichiers pédagogiques, seul le champ `value` d’une étape représente le contenu échangé. Les fichiers [état](examples/etat.json), [ouverture du terrier](examples/action.json), [effet de la roquette](examples/effet.json), [saut](examples/saut.json) et [effet du saut](examples/effet-saut.json) sont directement utilisables comme messages.

## Vérifier hors ligne

Node.js 22.12 ou plus récent et npm suffisent. Après `npm ci`, les vérifications suivantes sont locales.

```sh
npm ci
npm test
npm run validate
npm run validate -- --list
npm run validate -- State examples/etat.json
npm run validate -- GameEvent examples/action.json
npm run validate -- GameEvent examples/saut.json
```

Le validateur accepte un nom de définition puis un fichier JSON. Il quitte avec le code 1 si le format ou une contrainte vérifiée ne convient pas. Il contrôle notamment les positions, les phases, les segments et la cohérence des révisions. La validité d’une action pendant un tour dépend ensuite de la décision du service de jeu. Utiliser uniquement des données fictives dans les fichiers de travail.

### Essayer une sortie monochrome

Rejouer trois moments d’une manche sans connexion ni matériel particulier.

```sh
npm run --silent screen
npm run --silent screen -- --after
npm run --silent screen -- --jump
```

Le [lecteur](tools/screen.mjs) imprime 24 lignes de 40 caractères ASCII. Le hamster actif `@` apparaît d’abord dans un terrier fermé. Depuis son point de départ, le hamster ouvre le plafond avec une roquette verticale de puissance 100 et conserve ses 100 PV. Une explosion trop proche peut toujours le blesser. À son prochain tour, un saut le ramène à la surface. Les exemples omettent les messages du tour adverse.

- `#` représente le sol, les chiffres les autres équipes et `+` une case partagée. L’acteur reste prioritaire.
- `R/G illimites` signifie que les roquettes et grenades sont disponibles sans limite. `SAUT < >` rappelle les deux directions de saut en cours de jeu.
- Les quatre dernières lignes donnent par équipe les PV de chaque hamster et le nombre de balles de pistolet restantes (`P`). Le suffixe `-` indique une absence.

Le plateau projeté peut masquer de petites cavités. Les commandes et les positions utilisent toujours les cellules de la carte originale.

## Comparer à un service de recette

Sur un réseau de confiance, avec un service V2 disponible, `npm run test:live` crée une partie temporaire, s’abonne aux trois canaux et compare les échanges et les plafonds annoncés aux modèles des seize routes. Le test vérifie les trois armes, la déformation du terrain, le saut, les changements de tour, la reprise et le refus d’une action en lecture seule. Le test ferme les sessions sans enregistrer leurs valeurs privées et indique si le premier hamster a commencé dans un terrier ou en surface. La manche vide disparaît suivant le délai normal.

```sh
API_URL=http://127.0.0.1:3100 REDIS_HOST=127.0.0.1 REDIS_PORT=6379 npm run test:live
```

Ces adresses locales sont les valeurs par défaut. Remplacer les hôtes par les adresses fournies si le service se trouve sur une autre machine. Si le service de recette annonce une probabilité de terrier différente de 30 %, transmettre au test la même valeur avec `BURROW_CHANCE`. Cette variable définit la valeur attendue par le test. Le mot de passe administrateur de Redis n’est jamais nécessaire.

## Faire évoluer le contrat

Modifier [les objets](tools/model.mjs) ou [les opérations](tools/http.mjs), puis lancer `npm run generate` et `npm test`. Le test détecte les fichiers générés périmés et les exemples manquants pour les corps HTTP. Une rupture de compatibilité exige une nouvelle version majeure et une publication séparée. Le [guide de migration](docs/PROTOCOLE-V2.md#compatibilité) détaille les écarts avec la V1.
