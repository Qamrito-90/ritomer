# 050 — Missions locales de préparation du mapping

**Terminée et archivée.** La [PR #138](https://github.com/Qamrito-90/ritomer/pull/138) a livré le lot sur `main` dans le périmètre du dossier synthétique. [Bilan de M3](../../docs/product/v1-plan.md#bilan-de-m3)

La campagne `M3-050-BUSINESS-20261203` du 3 décembre 2026 a qualifié les sept cas du lot M3-050-LOCAL-20261202 sur PostgreSQL et dans le navigateur. Le CPO a validé cette qualification locale (ON AVANCE, 10/10).

Le comptable du tenant et du dossier synthétiques M2 lance la préparation du compte 1000 depuis la carte. Ritomer journalise deux lectures versionnées (ligne libre et catalogue admissible), réserve au plus une inférence sur simulateur, puis propose une revue sourcée. L'accord porte sur la version affichée. Accord, rejet, annulation et expiration laissent le compte sans affectation. La consultation retrouve le journal durable.

Le serveur borne l'accès à la session, au tenant, au dossier, à l'acteur et au rôle ACCOUNTANT. Une décision vérifie en transaction l'état, la proposition, sa version, la ligne libre et le catalogue courants. Le budget de démonstration est de deux lectures, une tentative simulée et zéro USD externe. L'échéance absolue est un paramètre de démonstration (120 secondes). Une transition terminale est définitive. Le marqueur de consommation et le reçu M2 sont corrélés à une intention persistée avant émission. Un arrêt ne réémet jamais une inférence. Sans proposition durable, une consommation avérée ou incertaine est indiquée comme résultat inconnu.

### Mandat local initial du 2 décembre 2026

```text
OWNER_DECISION_RECORD
DECISION_ID=M3-050-LOCAL-20261202-OWNER
DECISION=APPROVE_WITH_CONDITIONS
DECIDED_BY=Luis Allauca
DECISION_DATE_UTC=2026-12-02T15:16:16Z
AUTHORIZED_ACTION=Implémentation locale, tests hors campagne sensible, corrections, revue locale, préparation de la fiche de campagne
AUTHORIZED_SCOPE=Plan M3 et complément du 2 décembre 2026 à 15:58, deux incréments, file-set ci-dessous
BOUND_OBJECT=f014ea65c17524c428b04da830dd097b1763a61e ; PR et artefact d'exécution NON_APPLICABLE
CONDITIONS=050 reste active ; un Builder ; Flyway, DataSource et historique uniques ; le schéma ordinaire V11 fonctionne ; aucun appel fournisseur ; échéance globale 2026-12-23T15:16:16Z
ACCEPTED_RESIDUAL_RISKS=La preuve intégrée exige la future campagne autorisée
EXPLICITLY_NOT_AUTHORIZED=Campagne PostgreSQL/navigateur, appel fournisseur, delivery GitHub, merge, production
```

| TYPE | STATUS | RECORD_ID | BOUND_OBJECT / BOUND_SCOPE | CONDITIONS |
|---|---|---|---|---|
| IMPLEMENTATION_AUTHORIZED | YES | M3-050-LOCAL-20261202-IMPL | Plan et complément du 2 décembre 15:58, base f014ea65c17524c428b04da830dd097b1763a61e, périmètre ci-dessous | 21 jours calendaires partagés depuis 2026-12-02T15:16:16Z, 0 jour consommé au départ, revues et attentes comprises, 0 USD |
| DELIVERY_AUTHORIZED | NO | M3-050-LOCAL-20261202-DEL | Lot local 050 | Arrêt avant commit/push/PR |
| MERGE_AUTHORIZED | NO | M3-050-LOCAL-20261202-MERGE | NON_APPLICABLE | Aucune PR |
| SENSITIVE_EXECUTION_AUTHORIZED | NO | M3-050-LOCAL-20261202-EXEC | Campagne locale M3 | Soumettre les octets, SHA-256, environnement et commandes |
| PRODUCTION_AUTHORIZED | NO | M3-050-LOCAL-20261202-PROD | NON_APPLICABLE | Aucune action |
| DELIVERY_COMPLETE | NO | M3-050-LOCAL-20261202-FIN | Lot local | Étape d'implémentation |

### Périmètre autorisé

Les préfixes K et T désignent respectivement `backend/src/main/kotlin/ch/qamwaq/ritomer/` et `backend/src/test/kotlin/ch/qamwaq/ritomer/`. R désigne `backend/src/main/resources/`, F désigne `frontend/src/`. Les accolades développent les noms individuellement.

```text
+ specs/{active,done}/050-m3-agent-missions-v1.md (done réservé à une clôture ultérieure)
+ backend/src/main/java/ch/qamwaq/ritomer/missions/package-info.java
+ K/missions/domain/AgentMission.kt
+ K/missions/application/{AgentMissionService,AgentMissionTools,AgentMissionRepository}.kt
+ K/missions/api/AgentMissionController.kt
+ K/missions/infrastructure/{persistence/JdbcAgentMissionRepository,local/AgentMissionLifecycle}.kt
+ R/db/m3-local/V12__agent_missions.sql
+ K/mapping/access/MappingMissionAccess.kt
+ contracts/{openapi/agent-missions-api.yaml,db/agent-missions-v1.md}
+ T/{AgentMissionApiTest,missions/AgentMissionServiceTest,missions/AgentMissionCampaignFixture}.kt
+ backend/src/test/resources/missions/agent-missions-proof.sql
+ F/lib/api/{agent-missions.ts,agent-missions.test.ts}
+ frontend/e2e/m3/{playwright.config.ts,agent-missions.spec.ts}
~ R/application-local.yml
~ K/mapping/application/MappingSuggestionInferenceService.kt
~ K/ai/access/MappingSuggestionInferenceAccess.kt
~ K/ai/infrastructure/openai/{OpenAiMappingSuggestionAdapter,OpenAiMappingTrial}.kt
~ T/ai/infrastructure/openai/{OpenAiMappingSuggestionAdapterTest,OpenAiMappingTrialTest}.kt
~ F/app/{ai-mapping-suggestions-panel.tsx,ai-mapping-suggestions-panel.test.tsx}
~ F/lib/{local-feature-flags.ts,local-feature-flags.test.ts}
~ F/vite-env.d.ts
~ README.md
~ docs/product/{product-roadmap,v1-plan}.md
~ docs/present/{architecture-cadrage-v1,ai-cadrage-v1,ux-cadrage-v1}.md
~ docs/ui/ui-foundations-v1.md
~ runbooks/local-dev.md
```

**Risque C**, surface FULLSTACK, DB et CONTRACTS. Tests unitaires, API, simulateur, vérification Modulith, CI frontend et builds sur le lot local. Une revue technique distincte examine l'objet stabilisé. La campagne métier a vérifié rejet, annulation, expiration navigateur fermé et accord sur la proposition en version 1 sans affectation du compte 1000. Pour chacune des trois coupures M2, le premier redémarrage a inscrit la cause terminale et le second a retrouvé le même historique, sans nouvel envoi. Les sept missions ont retrouvé V1 à V12 dans le même historique Flyway. La cessation automatique a libéré les ressources sans rattrapage. L’autorisation de cette exécution est consommée. L'affectation d'une proposition appartient à M4.
