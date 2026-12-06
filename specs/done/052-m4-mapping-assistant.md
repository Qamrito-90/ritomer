# 052 — Décider de l’affectation depuis la fiche du compte

Spec archivée. M4-P2 a été livré sur `main` le 5 décembre 2026. Le CPO a accepté la qualification locale de la campagne `m4-052-diagnostic-03` sur six comptes synthétiques. La clôture documentaire porte sur ce périmètre.

## Qualification locale

Sur les six comptes synthétiques et le simulateur local, le comptable a appliqué, corrigé ou rejeté la proposition depuis la fiche. La recette Chromium, backend et PostgreSQL a vérifié les deux abstentions, le brouillon et les quatre vues après décision. Après redémarrage, modification puis suppression manuelles, le reçu de décision conserve son lien avec l’affectation initialement enregistrée. Les contrôles de rollback, de concurrence, de droits, d’isolation et d’archive ont réussi.

Les 11 jalons navigateur ont réussi. Le superviseur a rapproché les 15 envois simulés par UUID et SHA-256. Le parcours manuel est resté utilisable en mode dégradé. Le diff exécuté avait pour SHA-256 `a057356b5837daba1df92f318659e78c11903bab263e2c2ecc67c724658a1489` sur la base `140e3c7714c7bc8a3983e8af60526564d5c165f0`. La qualité d’un modèle réel, la validation professionnelle en fiduciaire et la production restent hors de cette qualification. [Preuves et conditions de la campagne](../../runbooks/local-dev.md#m4--décision-depuis-la-fiche-du-compte)

## Bilan de M4-P2

La campagne 03 du 5 décembre 2026 a exercé le parcours complet dans un seul dossier de démonstration. Elle comprend neuf étapes Chromium et deux sous-étapes, 41 contrôles et 35 instantanés SQL sur 16 missions. Les numéros ci-dessous sont ceux des reçus de cette campagne. Le [scénario exécuté](../../frontend/e2e/m4/mapping-assistant.spec.ts) et le [runbook](../../runbooks/local-dev.md#m4--décision-depuis-la-fiche-du-compte) permettent de retrouver les assertions et les reçus.

| Critère | Preuve observée | Limite |
|---|---|---|
| Objectif, outils de lecture, preuve ou abstention | La mission lit le compte libre et le catalogue. Les propositions portent une version et une preuve. Les contrôles 4 à 17 couvrent la décision sur proposition et les abstentions pour cible ambiguë ou preuves insuffisantes. Les 15 envois simulés ont été rapprochés des intentions par UUID et empreinte. | Le [corpus](../../evals/mapping/m4-synthetic-cases-v1.json) fixe quatre rubriques attendues et deux abstentions sur la taxonomie v2. Le simulateur fournit volontairement une autre cible pour le compte 1100 afin d’exercer la correction. La pertinence et les seuils de qualité d’un modèle réel restent à mesurer. |
| Décision exacte, affectation et audit | Sept décisions terminales relient acteur, mission, proposition, reçu et audit. ACCEPT inscrit la cible proposée, CORRECT la cible choisie, REJECT laisse le compte libre. Les contrôles 4 à 17 suivent aussi le redémarrage, puis la modification et la suppression manuelles. Le reçu garde l’UUID et la cible d’origine. | Résultat établi sur les missions synthétiques observées. Les deux abstentions se terminent sans décision d’affectation. |
| Proposition périmée, double envoi et perte de réponse | Les contrôles 18 à 29 couvrent la panne d’audit avec rollback, les décisions concurrentes, le rejeu et la prise de la ligne par le parcours manuel. Le navigateur relit après perte de réponse et reprend après une perte avant traitement. Le SQL permet de vérifier l’absence de double mutation. | Pannes injectées et ordonnancements du scénario local. |
| Droits, isolation et archive | Contrôles 30 à 32 et 35 à 41. Lecteur et second comptable en lecture et décision, autre tenant et retrait d’accès en lecture, CSRF en écriture. Le scénario exerce aussi le réimport et l’archivage. | L’isolation est établie pour les opérations, acteurs et tenants testés. |
| Continuité manuelle et fiche du compte | L’expiration et l’indisponibilité laissent le parcours manuel utilisable (contrôles 33 et 34). La mission dégradée compte zéro tentative. Après ACCEPT et CORRECT, la fiche actualise contrôles, synthèse financière, états et justifications. La saisie manuelle engagée avant ACCEPT est conservée. | Chromium local et simulateur M2. La validation professionnelle en fiduciaire reste ouverte. |
| Compatibilité historique | Après migration, les deux missions historiques aboutissent à AGREED avec zéro écriture de mapping (contrôles 1 à 3). La fixture de service V12 vérifie le refus de M4 avant création. | La campagne 03 a exercé la configuration combinée. Le démarrage autonome V12 sur le port 15450 reste hors de cette invocation. |

La [PR 142](https://github.com/Qamrito-90/ritomer/pull/142) a livré le lot sur `main` au [squash `d71fc237725c5a3b695760f4f95d324226536838`](https://github.com/Qamrito-90/ritomer/commit/d71fc237725c5a3b695760f4f95d324226536838). Son arbre est `8206f4df3c81963ca5171f564afc86f08e08baee`. Depuis la campagne, seuls sept documents du lot avaient changé. Le diff livré compte 34 chemins et 181 604 octets, SHA-256 `3acf7126c773217998c990743d195b2e3505c858f092bbf69ab39e00d699c9e2`. Les deux CI post-fusion ont réussi sur ce squash dès la première tentative. [Backend](https://github.com/Qamrito-90/ritomer/actions/runs/47525518260/attempts/1) · [Frontend](https://github.com/Qamrito-90/ritomer/actions/runs/47525518169/attempts/1)

## Mandat M4-P2 initial

OWNER_DECISION_RECORD · M4-P2-LUIS-20261205 · APPROVE · Luis Allauca · 2026-12-05T05:11:51Z.
IMPLEMENTATION_AUTHORIZED=YES · M4-P2-LOCAL-052 · plan M4-P2, périmètre ci-dessous, un seul Builder. Le mandat couvre la construction, les tests ordinaires, les corrections, la revue et la préparation complète de la campagne. DELIVERY_AUTHORIZED=NO, MERGE_AUTHORIZED=NO, SENSITIVE_EXECUTION_AUTHORIZED=NO, PRODUCTION_AUTHORIZED=NO, DELIVERY_COMPLETE=NO.
Budget partagé de 21 jours calendaires depuis l’accord, échéance 2026-12-26T05:11:51Z, 0 CHF. À 05:14:08Z le 5 décembre, 2 min 17 s étaient consommées. Sur changement matériel de périmètre, refus de permission, preuve inaccessible ou budget atteint, remettre le constat et la décision nécessaire.

## Deux incréments

1. Donner aux nouvelles missions du dossier synthétique M4 un mode de décision durable. Sur proposition versionnée, accepter la cible, corriger vers une autre feuille admissible ou rejeter. Vérifier les droits et la base sous verrou, prendre un instant d’admission unique et écrire dans la même transaction le mapping, le reçu, l’événement et l’audit. Le rejeu compare action, cible et base. Les missions historiques, y compris en attente, conservent leur sémantique. Le profil V12 refuse M4 avant création.
2. Raccorder la fiche UX96 à la mission du compte choisi et à la relecture de l’affectation actuelle. Préparer les cas simulés et la campagne navigateur/backend/PostgreSQL, y compris perte de réponse, rollback, migration et cessation. Garder distincts résultat simulé, qualité d’un modèle réel et décision comptable. Aucun appel fournisseur.

## Fichiers du lot

Cet inventaire conserve les chemins du lot applicatif au moment de la PR 142, avant le déplacement de cette spec. Le dossier de preuves et les artefacts de campagne résident hors du diff dans out/m4-052-local.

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
