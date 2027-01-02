# 055 — Préparer la revue des comptes sans affectation

**M6.1 · Terminée · Périmètre local synthétique · Risque C**

La [PR nº 146](https://github.com/Qamrito-90/ritomer/pull/146) a livré cette capacité le 31 décembre 2026 sur [main](https://github.com/Qamrito-90/ritomer/commit/c67a9181370f168b288e33703c5581c14cc80cf7). Les trois états et les refus ont été observés avec Codex local. Le client Java a aussi vérifié le réimport sur une même connexion. Les contrôles backend et frontend ont réussi sur le commit final, avec 898 tests backend. La qualification se limite aux données synthétiques et à un audit éphémère.

Le comptable veut savoir quels comptes restent à affecter dans son dossier. La réponse porte uniquement sur la dernière balance. Elle ne conclut jamais sur la conformité des affectations ou la clôture.

## Capacité partagée

Le [contrat V1](../../contracts/ai/list-unmapped-accounts-v1.json) définit le nom, la description et les schémas. [UnmappedAccountsTool](../../backend/src/main/kotlin/ch/qamwaq/ritomer/mapping/access/UnmappedAccountsTool.kt) lie ce contrat à `ManualMappingService.getProjection`. Un appelant interne injecte `MappingToolCatalog` via `mapping::access`, ouvre l’outil pour les dossiers autorisés par l’hôte et utilise `call` sans MCP. L’adaptateur STDIO publie cette seule lecture sur demande expresse. Les deux outils M3 restent réservés aux préconditions de la mission de mapping.

| Situation | Réponse attendue |
| --- | --- |
| Aucune balance | `NO_IMPORT`, version et nombre inconnus, liste vide |
| Balance intégralement affectée | `COMPLETE`, version courante, zéro compte |
| Affectations manquantes | `PENDING`, version courante, nombre exact, codes et libellés dans l’ordre d’import |

Rejeter toute incohérence avec le résumé de projection et tout dépassement de capacité. Aucun résultat partiel. Les libellés sont des données non fiables. Aucune écriture, aucun accès aux tables, aucune transmission à un modèle.

## Critères de qualification

- Le [client Java](../../backend/src/test/kotlin/ch/qamwaq/ritomer/mcp/LocalMcpServerTest.kt) découvre le contrat exact et retrouve les trois réponses de l’appel direct. Vérifier la concordance texte et contenu structuré, puis la nouvelle version après import sur une même connexion.
- Le serveur refuse les outils inconnus. La [capacité](../../backend/src/test/kotlin/ch/qamwaq/ritomer/mcp/UnmappedAccountsToolTest.kt) refuse les arguments supplémentaires, l’accès hors dossier ou entreprise, les droits retirés, l’expiration, le dépassement de délai et l’échec d’audit. Un refus ne révèle aucune donnée du dossier.
- Le [lancement local](../../runbooks/local-dev.md#055--serveur-mcp-local) reste indépendant du démarrage Spring. Conserver Modulith, les deux suites backend hors DB et le build. Vérifier le véritable client de Codex par appels explicites sur un profil isolé.
- Limiter la preuve à ce processus de test. Les identités partagées, la persistance, la sélection conversationnelle de l’outil, le client MCP intégré et le multi-fournisseur restent hors périmètre.
