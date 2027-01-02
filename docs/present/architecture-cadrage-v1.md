# Architecture Cadrage V1

## Role du document

Ce document est la synthese canonique de la verite architecture du present pour la V1 executable.

Il ne remplace ni les ADRs, ni les specs, ni les contrats, ni les runbooks. Il fixe le cadre executable courant et renvoie vers les artefacts de detail du repo vivant.

## Ce qui est vrai maintenant

M4-P2, livré sur `main`, raccorde les missions à la commande déterministe du module de mapping sur la configuration combinée V28. Le reçu, l’affectation et les audits partagent la transaction du dossier. [Spec 052](../../specs/done/052-m4-mapping-assistant.md)

- Le produit s'execute dans un monolithe modulaire Kotlin / Spring Boot.
- Les frontieres de modules sont strictes et verifiees.
- L'API publique V1 reste REST-first.
- Les endpoints canoniques restent sous `/api/closing-folders/...`.
- PostgreSQL est la base principale ; Flyway est la source de verite du schema.
- La cible de production V1 est Google Cloud, Cloud Run depuis le code source, en `europe-west6`, avec Cloud SQL for PostgreSQL 17 Enterprise en HA regional / Private IP.
- Le developpement local et la suite nominale de tests ne requierent ni Docker, ni Docker Compose, ni Testcontainers.
- `./gradlew test` reste le rail nominal sans PostgreSQL reel ; `dbIntegrationTest` reste opt-in avec configuration explicite.
- Le multi-tenant est applique par `tenant_id` partout, avec scoping applicatif d'abord et RLS progressive ensuite.
- L'audit est append-only sur les mutations metier significatives ; les lectures closes en `GET` sur les read-models actuels n'ecrivent pas d'audit.
- Le coeur produit livre reste closing, import, mapping manuel, mapping assiste no-provider, controls, financial previews, workpapers, document storage, verification reviewer de la preuve, export pack audit-ready, read-model backend REST d'annexe minimale et surfaces frontend de confiance E2E.
- `029` est une vague frontend livree sur les contrats REST existants. Elle ne cree aucun backend nouveau, aucun endpoint nouveau, aucun GraphQL, aucun microservice IA, aucune table, aucune migration DB et aucune nouvelle persistance.
- `030` livre une capacite REST-first de mapping assiste no-provider : read-model backend de suggestions, port `ai::access` minimise, adapter stub sans modele reel, contrat OpenAPI dedie, decision humaine idempotente et UI de revue humaine.
- `030f` ajoute une persistance tenant-scopee dediee a l'idempotence des decisions humaines de suggestion via `mapping_suggestion_decision_request`; cette table ne donne aucune autorite metier a l'IA.
- Apres `030`, les increments `032` a `035` durcissent les consumers et refreshs frontend sans modifier le backend, les contrats ou l'architecture ; `036` a `041` restent une demo et des preuves locales sur donnees synthetiques, pas une authentification SaaS durable ni un environnement partage.
- Avec M1.1A, le backend porte un principal applicatif, relit l'autorite PostgreSQL aux frontieres metier protegees et conserve la surete tenant/MDC. Le correctif M8 ferme l'exposition web Prometheus ; seuls health et info restent exposes.
- M1.1B implemente le kernel backend de session HTTP opaque, cookie `__Host-ritomer-session`, CSRF, rotation, expiration, invalidation et bootstrap/login/logout local/test. Il est process-local et desactive par defaut.
- La fondation M1.1 locale/synthetique A/B/C/D est livree ; D par la [PR #127](https://github.com/Qamrito-90/ritomer/pull/127), squash `3d1fad45cf930f446aba50d2e328958cfb1d812a` du 04.10.2026. [046](../../specs/done/046-authenticated-session-foundation-v1.md) est Done. [047](../../specs/done/047-shared-oidc-session-v1.md) est Done. La PR #130 a livré le socle M1.2 et la [PR #131](https://github.com/Qamrito-90/ritomer/pull/131) le complément qualifié par B39 en non-production. La preuve integree de candidate-05 du 03.10.2026 et les CI du 04.10.2026 restent distinctes, avec leurs reserves. M1 est terminé pour le parcours authentifié convenu.
- M1.2 ajoute le profil exclusif `shared-internal`, Google OIDC direct, un binding issuer/subject vers l'acteur existant et Spring Session JDBC. Principal minimal avant sauvegarde, aucun token fournisseur persiste, transaction OIDC partagee de cinq minutes consommee avant echange, recreation de session au login et revalidation du binding a chaque requete. V11 additive et les cinq cas M12 ont ete qualifies sur PostgreSQL local le 07.10.2026, dont continuite A1/B/A2, logout et second compte independant avec IdP synthetique. Targeted 2/13, FULL 12/55 puis qualification 1/5 passent sans echec, erreur, skip ou chevauchement de phases ; cessation et nettoyage sont attestes. Les 13 cibles sont inclus dans les 55 historiques. Cette preuve locale ne qualifie ni Google reel, ni HTTPS reseau, ni Cloud ou delivery. Voir [ADR 0008](../adr/0008-shared-google-oidc-jdbc-session.md), [contrat DB](../../contracts/db/shared-oidc-session-v1.md) et [archive PostgreSQL du 7 octobre](../../runbooks/archive/m1-2-shared-nonproduction-avant-nettoyage-20261114.txt#L1255).
- Le frontend partage est embarque uniquement par `bootJar -PbundleFrontend=true`, apres build frontend ; le build standard ne depend pas de Node et ne conserve aucun asset de cet opt-in. Origine HTTPS canonique et proxy explicite, sans fallback API/OAuth ni bearer partage. La reprise du 9-10 octobre 2026 reutilise l'unique SQL existante et prouve la connexion privee en verify-full, ses controles negatifs, V1-V11 et les droits runtime. La base logique et le service HTTP M1.2 existent ; CLOUD07 passe ses 774 tests backend et son canary reel. Les essais A du 10 octobre ne qualifient pas Google : premier retour refuse rapporte avec assertion de parcours en echec, puis refus de securite du navigateur rapporte par l'owner. La cause du premier echec reste indeterminee ; les tentatives sont arretees sans contournement, B et les phases applicatives non executes. Le retour au repos de cet essai est vérifié séparément. Les résultats d’octobre restent historiques. Voir l'etat date du runbook.
- M1.1B ne livre aucun frontend ou coordinator navigateur, aucun OIDC reel ou environnement partage et aucune session distribuee. Il n'ajoute ni dependance, ni migration, ni provisioning.
- Ce cadrage ne constitue aucune autorisation. Les etats de review, delivery, merge, decision owner et autorisation vivent uniquement dans les Evidence Packs, la pull request et les records specialises.
- M2 utilise le SDK Java officiel OpenAI derrière le port interne du backend. 049 est livrée sur le périmètre synthétique qualifié, avec accès réel désactivé par défaut. [Bilan de M2](../product/v1-plan.md#bilan-de-m2)
- Le module `missions` livré par M3 conserve dans PostgreSQL le journal et la décision humaine. La mission journalise deux lectures versionnées. La première vérifie le compte libre du tenant et du dossier autorisés. La seconde lit le catalogue des rubriques admissibles. La campagne M3 sur base jetable a vérifié V1 à V12 dans le même historique Flyway et la persistance après redémarrage. [Bilan de M3](../product/v1-plan.md#bilan-de-m3)
- Les artefacts `030d` et `042` restent historiques ou en backlog. M2 a suivi les specs 048 et 049.
- `workpapers` reste le module proprietaire pour la justification, les documents et leur verification reviewer ; `011` et `012` n'introduisent pas de module transverse `documents`.
- Le binaire documentaire est stocke en object storage prive ; le download V1 reste backend-only sans signed URL publique.
- `exports` est maintenant un module proprietaire distinct qui persiste un `export_pack` immutable, assemble un `ZIP` synchrone et deterministe, et telecharge ce pack via le backend uniquement.
- L'annexe minimale `027` est un read-model deterministe, tenant-scoped, operationnel non statutaire, non persiste, non exporte, sans IA, sans migration DB et sans `audit_event` sur `GET`.

- Le profil local canonique active la session, avec un Vite 127.0.0.1:5173 et un backend 127.0.0.1:8080, sans bearer navigateur. Le bootstrap D installe la projection fermee et la garde commune avant refresh/Flyway ; son runtime selectionne exclut JUnit, fixtures et ressources de test. Le rail sequentiel supervise les processus, les delais, la quarantaine et la reprise cleanup-only. Le kernel general reste default-off ; application-dev reste separe. L'OIDC partage et la session distribuee relevent de M1.2.

## Environnement partagé qualifié en non-production

La migration de [M5.1](../../specs/done/053-shared-m4-decision.md) reprend les migrations V1 à V28, dont V12. V29 limite les missions partagées à deux dossiers enregistrés, un par entreprise. Une connexion PostgreSQL dédiée garde le verrou de la mission pendant les transactions métier. Après perte du verrou, la relève relit l’état durable. Si la tentative a été consommée sans résultat enregistré, la mission passe à `UNKNOWN_RESULT` sans réémission. [Contrat de persistance](../../contracts/db/agent-missions-v1.md)

Le complément Cloud M1.2 utilise une image serveur/opérateur commune,
Cloud Build régional depuis les sources et JRE non-root, sans Docker local.
L'EPP ferme la configuration avant logs/beans. L'opérateur Job sans serveur
assume le rôle migrator sur chaque connexion Flyway, prépare les seules identités
synthétiques et vérifie les droits runtime. La route privée retenue est Direct VPC
egress / PSA / DNS / CA partagée Cloud SQL avec JDBC verify-full ; les preuves
réelles de cette route ont été acquises lors de la reprise TLS. B39 a vérifié les admissions Google et corrélé les requêtes de profil, de pièce et d’export de chaque tenant sur deux instances d’une même révision. La confidentialité est établie dans les fenêtres et destinations du contrat. Voir le
[runbook M1.2](../../runbooks/m1-2-shared-nonproduction.md).

## Lectures locales M6

La capacité [UnmappedAccountsTool](../../backend/src/main/kotlin/ch/qamwaq/ritomer/mapping/access/UnmappedAccountsTool.kt) appartient à `mapping::access`. Elle réutilise le service de mapping. [BalancePreparationTool](../../backend/src/main/kotlin/ch/qamwaq/ritomer/controls/access/BalancePreparationTool.kt) appartient à `controls::access` et lit une fois `ControlsService.getControls`. Chaque module conserve son contrat, sa projection, ses contrôles de cohérence et ses limites de contenu. [AuthorizedFolderRead](../../backend/src/main/kotlin/ch/qamwaq/ritomer/identity/access/AuthorizedFolderRead.kt) dans `identity::access` partage la vérification de session et du périmètre, le quota, le délai de projection et l’audit. Les services métier contrôlent les rôles et l’entreprise.

Le [serveur STDIO](../../runbooks/local-dev.md#055--serveur-mcp-local) et le SDK restent dans le classpath de test. Seul le lanceur synthétique installe l’identité locale et publie l’outil choisi. L’audit des appels est local et distinct des lectures HTTP. Le démarrage Spring, le registre de missions et les contrats REST restent inchangés.

## Trajectoire architecture approuvee, non livree

- La [trajectoire MCP](../product/product-roadmap.md#model-context-protocol) reporte le client intégré et le multi-fournisseur. Aucune mutation n’est exposée.
- Cette trajectoire n'introduit dans M0 ni nouveau module runtime, ni microservice, ni GraphQL, ni RLS generalisee, ni nouveau deploiement.

## Ce qui est explicitement hors scope maintenant

- GraphQL actif dans le runtime courant
- microservices introduits par confort theorique
- service IA dedie obligatoire dans la V1 courante
- activation permanente du fournisseur ou extension du mapping IA à des données réelles
- Docker local obligatoire pour le developpement nominal
- Testcontainers comme prerequis du flux par defaut
- RLS generalisee sur toutes les tables tout de suite
- acces cross-module par repository direct
- modification des anciennes migrations Flyway
- signed URLs publiques et module transverse `documents`

## Decisions non negotiables du present

- Le monolithe modulaire reste la forme cible de la V1.
- Les interactions inter-modules passent par des interfaces explicites ou des evenements applicatifs.
- Le domaine reste pur ; l'infrastructure depend du domaine, jamais l'inverse.
- Toute table metier tenant-scopee porte `tenant_id`.
- Aucun repository ne contourne le scoping tenant.
- Toute migration Flyway posee est immutable ; tout changement de schema passe par une nouvelle migration.
- Les choix d'architecture doivent rester compatibles avec Cloud Run, Cloud SQL et le no-Docker local.
- Les read-models du present restent synchrones, derives et sans persistance de resultat quand les specs le disent.

## Artefacts vivants detailles du repo

- `docs/adr/0001-monolithe-modulaire.md`
- `docs/adr/0002-rest-first-graphql-later.md`
- `docs/adr/0003-ai-gateway-evidence-first.md`
- `docs/adr/0004-multi-tenancy-audit-rls-progressive.md`
- `docs/adr/0005-front-ui-stack-and-design-system.md`
- `docs/adr/0006-postgresql-cloud-sql-no-docker-v1.md`
- `docs/adr/0007-authenticated-session-boundary.md`
- `docs/product/product-roadmap.md`
- `docs/product/v1-plan.md`
- `runbooks/local-dev.md`
- `specs/done/002-core-identity-tenancy-closing.md`
- `specs/done/003-import-balance-v1.md`
- `specs/done/005-manual-mapping-v1.md`
- `specs/done/006-controls-v1.md`
- `specs/done/007-financial-summary-v1.md`
- `specs/done/018-frontend-financial-summary-preview-v1.md`
- `specs/done/019-frontend-financial-statements-structured-preview-v1.md`
- `specs/done/020-frontend-workpapers-read-model-v1.md`
- `specs/done/021-frontend-workpapers-maker-update-v1.md`
- `specs/done/022-frontend-document-upload-only-v1.md`
- `specs/done/023-frontend-document-download-only-v1.md`
- `specs/done/024-frontend-workpapers-panel-extraction-v1.md`
- `specs/done/025-frontend-document-verification-decision-only-v1.md`
- `specs/done/026-frontend-workpapers-panel-decomposition-v1.md`
- `specs/done/027-annexe-minimale-v1.md`
- `specs/done/028-docs-present-realignment-after-027-v1.md`
- `specs/done/029-pilot-closing-workflow-e2e-confidence-hardening-v1.md`
- `specs/done/030-ia-mapping-assiste-suggestion-review-v1.md`
- `specs/done/032-controls-readiness-deterministic-consumer-hardening-v1.md`
- `specs/done/033-pilot-core-flow-ui-refresh-consistency-v1.md`
- `specs/done/034-pilot-balance-import-history-diff-ui-v1.md`
- `specs/done/035-pilot-export-pack-minimal-annex-refresh-ui-v1.md`
- `specs/done/036-local-integrated-demo-real-backend-seed-v1.md`
- `specs/done/037-local-integrated-demo-manual-business-smoke-v1.md`
- `specs/done/038-local-demo-closing-workbench-ux-cockpit-v1.md`
- `specs/done/039-local-demo-data-heavy-ux-polish-v1.md`
- `specs/done/040-internal-poc-global-smoke-v1.md`
- `specs/done/041-internal-poc-blockers-ux-readiness-v1.md`
- `specs/backlog/042-controlled-ai-mapping-runtime-pilot-v1.md`
- `specs/done/043-controlled-fiduciary-pilot-readiness-v1.md`
- `specs/done/044-design-partner-readiness-v1.md`
- `specs/done/045-design-partner-research-protocol-v1.md`
- `specs/done/046-authenticated-session-foundation-v1.md`
- `specs/done/008-financial-rubric-taxonomy-v2.md`
- `specs/done/009-financial-statements-structured-v1.md`
- `specs/done/010-workpapers-v1.md`
- `specs/done/011-document-storage-and-evidence-files-v1.md`
- `specs/done/012-evidence-review-and-verification-v1.md`
- `specs/done/013-exports-audit-ready-v1.md`
- `contracts/db/*`
- `contracts/openapi/minimal-annex-api.yaml`
- `contracts/openapi/mapping-suggestions-api.yaml`
- `contracts/openapi/auth-session-api.yaml`
- `contracts/openapi/*`

## Regle de maintenance

Mettre a jour ce document seulement si la verite architecture du present change reellement, par exemple :

- changement de runtime ou de cible plateforme
- changement de forme d'API active
- changement durable des frontieres de modules
- changement durable des regles tenancy / audit / storage / migrations
- sortie d'un hors-scope devenu reellement actif

Ne pas y recopier le detail des specs ni des ADRs.

## References Word sources utilisees

- `docs/reference-word/2.3-Architecture-Cadrage-V1.docx`

Le Word `2.3` est un snapshot de cadrage. Il s'arrete avant les specs closes `006` a `013` et ne reflete plus la verite actuelle sur `controls`, `financial-summary`, `financial-statements-structured`, `workpapers`, `document-storage-and-evidence-files`, `evidence-review-and-verification`, `exports-audit-ready`, `minimal-annex`, les surfaces frontend E2E livrees par `029` et le mapping assiste no-provider livre par `030`.

## Note de precedence

En cas d'ecart, le markdown canonique du repo prime sur le Word de reference.
