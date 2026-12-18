# Contribuer au protocole Retro Hamsters

Ce dépôt est public et doit rester exploitable par un étudiant sans accès au moteur ou au client de référence. Rédiger en français. Lire [le contrat V2](docs/PROTOCOLE-V2.md) et [l’exemple de synchronisation](examples/synchronisation.json).

- Versionner les formats HTTP et Redis. Décrire rôles, autorisations, codes de réponse, erreurs, tailles et unités. Signaler les changements incompatibles et distinguer propositions et formats testés.
- Documenter le cycle de vie d’une partie et d’une session, les commandes, les révisions, la resynchronisation et la traduction vers des écrans lents ou monochromes.
- Fournir les schémas lisibles par machine et des exemples JSON valides et fictifs. Inclure un terrain modifié, son décodage et le résultat attendu.
- Tester les exemples avec les schémas et comparer les formats aux échanges réels avant de déclarer une version stable. Documenter une commande de validation autonome.
- Exclure secrets, données réelles, références internes, ressources graphiques privées et code d’implémentation du jeu. Rendre chaque lien accessible à un lecteur sans autorisation particulière.

## Livraison coordonnée

Pour chaque évolution de Retro Hamsters, mettre à jour ensemble le serveur, le protocole et le client web. Vérifier la concordance des schémas et des types, exécuter les tests des trois dépôts et jouer un duel réel jusqu’au résultat. Après validation, fusionner les branches de travail sur `main` via des demandes de fusion dans les trois dépôts.
