# 052 — Décider de l’affectation depuis la fiche du compte

Spec active. Le 5 décembre 2026, le CPO a accepté la qualification locale de M4-P2 sur les critères de la campagne `m4-052-diagnostic-03`. La livraison reste en attente.

## Qualification locale

Sur les six comptes synthétiques et le simulateur local, le comptable a appliqué, corrigé ou rejeté la proposition depuis la fiche. La recette Chromium, backend et PostgreSQL a vérifié les deux abstentions, le brouillon et les quatre vues après décision. Après redémarrage, modification puis suppression manuelles, le reçu de décision conserve son lien avec l’affectation initialement enregistrée. Les contrôles de rollback, de concurrence, de droits, d’isolation et d’archive ont réussi.

Les 11 jalons navigateur ont réussi. Le superviseur a rapproché les 15 envois simulés par UUID et SHA-256. Le parcours manuel est resté utilisable en mode dégradé. Le diff exécuté avait pour SHA-256 `a057356b5837daba1df92f318659e78c11903bab263e2c2ecc67c724658a1489` sur la base `140e3c7714c7bc8a3983e8af60526564d5c165f0`. La qualité d’un modèle réel, la validation professionnelle en fiduciaire et la production restent hors de cette qualification. [Preuves et conditions de la campagne](../../runbooks/local-dev.md#m4--décision-depuis-la-fiche-du-compte)

## Mandat M4-P2 initial

OWNER_DECISION_RECORD · M4-P2-LUIS-20261205 · APPROVE · Luis Allauca · 2026-12-05T05:11:51Z.
IMPLEMENTATION_AUTHORIZED=YES · M4-P2-LOCAL-052 · plan M4-P2, périmètre ci-dessous, un seul Builder. Le mandat couvre la construction, les tests ordinaires, les corrections, la revue et la préparation complète de la campagne. DELIVERY_AUTHORIZED=NO, MERGE_AUTHORIZED=NO, SENSITIVE_EXECUTION_AUTHORIZED=NO, PRODUCTION_AUTHORIZED=NO, DELIVERY_COMPLETE=NO.
Budget partagé de 21 jours calendaires depuis l’accord, échéance 2026-12-26T05:11:51Z, 0 CHF. À 05:14:08Z le 5 décembre, 2 min 17 s étaient consommées. Sur changement matériel de périmètre, refus de permission, preuve inaccessible ou budget atteint, remettre le constat et la décision nécessaire.

## Deux incréments

1. Donner aux nouvelles missions du dossier synthétique M4 un mode de décision durable. Sur proposition versionnée, accepter la cible, corriger vers une autre feuille admissible ou rejeter. Vérifier les droits et la base sous verrou, prendre un instant d’admission unique et écrire dans la même transaction le mapping, le reçu, l’événement et l’audit. Le rejeu compare action, cible et base. Les missions historiques, y compris en attente, conservent leur sémantique. Le profil V12 refuse M4 avant création.
2. Raccorder la fiche UX96 à la mission du compte choisi et à la relecture de l’affectation actuelle. Préparer les cas simulés et la campagne navigateur/backend/PostgreSQL, y compris perte de réponse, rollback, migration et cessation. Garder distincts résultat simulé, qualité d’un modèle réel et décision comptable. Aucun appel fournisseur.

## Fichiers du lot

Les chemins suivants sont relatifs à la racine de la copie de travail. Le dossier de preuves et les artefacts de campagne résident hors du diff dans out/m4-052-local.

- `specs/active/052-m4-mapping-assistant.md`
- `evals/mapping/m4-synthetic-cases-v1.json`
- `contracts/openapi/agent-missions-api.yaml`
- `contracts/db/agent-missions-v1.md`
- `backend/src/main/kotlin/ch/qamwaq/ritomer/missions/domain/AgentMission.kt`
- `backend/src/main/kotlin/ch/qamwaq/ritomer/missions/application/AgentMissionService.kt`
- `backend/src/main/kotlin/ch/qamwaq/ritomer/missions/application/AgentMissionTools.kt`
- `backend/src/main/kotlin/ch/qamwaq/ritomer/missions/infrastructure/persistence/JdbcAgentMissionRepository.kt`
- `backend/src/main/kotlin/ch/qamwaq/ritomer/missions/infrastructure/local/AgentMissionLifecycle.kt`
- `backend/src/main/kotlin/ch/qamwaq/ritomer/mapping/access/MappingMissionAccess.kt`
- `backend/src/main/kotlin/ch/qamwaq/ritomer/shared/application/LocalClosingMigrations.kt`
- `backend/src/main/kotlin/ch/qamwaq/ritomer/devtools/DemoSeedLocalService.kt`
- `backend/src/main/resources/db/m4-local/V28__mission_mapping_decision.sql`
- `backend/src/test/kotlin/ch/qamwaq/ritomer/AgentMissionApiTest.kt`
- `backend/src/test/kotlin/ch/qamwaq/ritomer/missions/AgentMissionServiceTest.kt`
- `backend/src/test/kotlin/ch/qamwaq/ritomer/missions/AgentMissionCampaignFixture.kt`
- `backend/src/test/kotlin/ch/qamwaq/ritomer/missions/AgentMissionMappingDbIntegrationTest.kt`
- `backend/src/test/kotlin/ch/qamwaq/ritomer/devtools/DemoSeedLocalDatasetTest.kt`
- `backend/src/test/kotlin/ch/qamwaq/ritomer/ai/infrastructure/openai/OpenAiMappingSuggestionAdapterTest.kt`
- `backend/src/test/resources/missions/agent-missions-m4-proof.sql`
- `frontend/src/lib/api/agent-missions.ts`
- `frontend/src/lib/api/agent-missions.test.ts`
- `frontend/src/app/ai-mapping-suggestions-panel.tsx`
- `frontend/src/app/ai-mapping-suggestions-panel.test.tsx`
- `frontend/src/app/router.tsx`
- `frontend/e2e/m4/mapping-assistant.spec.ts`
- `frontend/e2e/m4/playwright.config.ts`
- `docs/product/product-roadmap.md`
- `docs/product/v1-plan.md`
- `docs/present/ai-cadrage-v1.md`
- `docs/present/architecture-cadrage-v1.md`
- `docs/present/ux-cadrage-v1.md`
- `docs/ui/ui-foundations-v1.md`
- `runbooks/local-dev.md`
