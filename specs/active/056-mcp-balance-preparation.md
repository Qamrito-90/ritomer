# 056 — Connaître la préparation de la dernière balance

**M6.2 · Active · Périmètre local synthétique · Risque C**

Le comptable veut savoir quelle balance est courante, combien de comptes restent à affecter et quelle étape vient ensuite. Cette synthèse reste disponible quand la [liste détaillée](../done/055-mcp-unmapped-accounts.md) dépasserait sa limite. Elle ne certifie ni les affectations ni le bouclement.

## Lecture

L’hôte injecte `ControlsToolCatalog` depuis `controls::access` et ouvre `balancePreparation` pour les dossiers autorisés de la session. Le [contrat V1](../../contracts/ai/get-balance-preparation-v1.json) accepte seulement `closingFolderId` au format UUID. [BalancePreparationTool](../../backend/src/main/kotlin/ch/qamwaq/ritomer/controls/access/BalancePreparationTool.kt) appelle une fois `ControlsService.getControls` pour une lecture autorisée et vérifie la cohérence de sa réponse. Seul le rapport à quatre champs est publié.

| closingFolderStatus | latestImportVersion | mapping | nextAction |
| --- | --- | --- | --- |
| DRAFT sans import | null | null | IMPORT_BALANCE |
| DRAFT avec affectations manquantes | Version courante | total et unmapped positif | COMPLETE_MANUAL_MAPPING |
| DRAFT avec mapping complet | Version courante | total et unmapped égal à zéro | null |
| ARCHIVED | Version ou null | Compteurs ou null sans import | null |

L’étape indique un besoin du dossier. Elle n’accorde aucun droit à l’utilisateur. Un refus ne contient aucun rapport. Ne publier ni montant, ni compte, ni libellé, ni chemin, ni verdict de clôture. Aucune écriture métier.

## Critères de qualification

- Comparer Controls, Kotlin, texte et contenu structuré MCP, y compris le réimport sur la même connexion. Conserver le contrat de 055 et son refus intégral pour 101 comptes non affectés. Vérifier et mesurer la synthèse sur ce même import.
- Conserver l’isolation par entreprise et dossier, la vérification des droits avant et après projection, la révocation, l’expiration du profil synthétique, les 60 tentatives et le délai de projection de deux secondes. Refuser toute incohérence et tout échec d’audit. L’audit local reste éphémère.
- Vérifier les deux lectures avec le [lanceur local](../../runbooks/local-dev.md#056--synthèse-de-préparation), chacune sur un lancement distinct. Tester le client Java et Codex isolé sans tour de modèle. Toute autre capacité reste inaccessible.
- Vérifier Modulith, les suites backend portables et Windows, le build et les contrats du `bootJar` sans SDK, serveur ni données de test. Aucune connexion DB, aucun fournisseur IA, aucun client intégré ou déploiement.
