# Ritomer — plateforme suisse de closing comptable IA-native

Ritomer construit un SaaS suisse de production du closing fiduciaire, multi-tenant, evidence-first et auditable, avec une UX premium claire sous pression. Le produit authentifié prime sur le site public et le métier garde le contrôle de toute décision engageante.

## Lecture canonique

`AGENTS.md` définit l'ordre de lecture et les règles permanentes. La gouvernance active du développement assisté par IA est indexée dans `docs/governance/ai-first/README.md`.

- roadmap produit canonique : `docs/product/product-roadmap.md` ;
- séquence exécutable : `docs/product/v1-plan.md` ;
- synthèse du présent : `docs/present/README.md` ;
- vérité UI durable : `docs/ui/ui-foundations-v1.md`.

## North Star et état réel

Le parcours cible est : utilisateur authentifié → tenant et rôle → dossier → objectif borné → outils et preuves → proposition → décision humaine → commande métier déterministe → vérification et audit.

| Statut | État actuel |
| --- | --- |
| `DELIVERED_AND_PROVED` | Noyau déterministe du closing, tenancy et RBAC applicatifs, import, mapping manuel, contrôles, previews, workpapers, documents, export, annexe minimale, audit append-only et mapping assisté no-provider. |
| `LOCAL_OR_SYNTHETIC_ONLY` | Fondation de session M1.1 locale livrée : A/B/C et raccordement D ([PR #127](https://github.com/Qamrito-90/ritomer/pull/127), squash `3d1fad45cf930f446aba50d2e328958cfb1d812a`). Intégration PostgreSQL/navigateur sur données synthétiques prouvée le 03.10.2026 sur candidate-05 ; simulation offline `mapping-suggestion-v2`. Aucune session partagée. |
| `LOCAL_OR_SYNTHETIC_ONLY` | [M6.1](specs/done/055-mcp-unmapped-accounts.md) donne à Codex local la liste des comptes à affecter dans un dossier synthétique. Le serveur MCP en lecture seule exige un lancement explicite. |
| `DOCUMENTED_NOT_IMPLEMENTED` | Cible de production Cloud Run/Cloud SQL HA, passerelle IA générale, suivi des appels à l’échelle du produit et client MCP intégré. |
| `QUALIFIED_NONPRODUCTION` | [047](specs/done/047-shared-oidc-session-v1.md) — socle OIDC/JDBC livré par la PR #130, complément intégré par la [PR #131](https://github.com/Qamrito-90/ritomer/pull/131). Le 26.11.2026, la campagne B39 a vérifié les trois connexions Google, le partage des sessions entre instances, la révocation, le logout et la continuité du second compte. Le repos et l’arrêt de Run et SQL sont vérifiés. [Résultats et limites](runbooks/m1-2-shared-nonproduction.md). |
| `NOT_STARTED` | Site public, bêta externe et production opérable. |

`DELIVERED_AND_PROVED` décrit des preuves du repo ; il ne signifie ni SaaS partagé, ni production, ni validation professionnelle. M2 a qualifié sur dossier synthétique une suggestion ponctuelle d’OpenAI Global, sous contrôle du comptable. L’accès réel reste désactivé par défaut. [Bilan de M2](docs/product/v1-plan.md#bilan-de-m2)

## Roadmap canonique résumée

La définition détaillée, les gates et estimations relatives vivent dans `docs/product/product-roadmap.md`.

```text
M0=CANONICAL_ROADMAP_REBASELINE
M1=AUTHENTICATED_PRODUCT_SHELL
M2=AI_RUNTIME_CORE
M3=AGENTIC_KERNEL_V1
M4=MAPPING_ASSISTANT_AGENT
M5=INTERNAL_ALPHA_HARDENING
M6=BUSINESS_TOOLS_AND_MCP
M7=PUBLIC_WEBSITE_AND_GTM_READINESS
M8=EXTERNAL_BETA_AND_PRODUCTION_READINESS

CRITICAL_PATH=M0_TO_M5
FIRST_AI_NATIVE_VERTICAL_SLICE=MAPPING_ASSISTANT_AGENT
```

Après l’alpha M5, M6.1 a livré la première lecture MCP locale sur données synthétiques. Le site M7 reste soumis à ses critères de préparation avant la bêta externe M8.

## Décisions structurantes

### Authentification M1

```text
AUTHENTICATION_SEQUENCE=M1_EARLY
LOCAL_DEV_AUTH_MODE=LOCAL_TEST_ONLY
LOCAL_DEV_AUTH_REPLACES_EXTERNAL_IDP_ONLY=YES
LOCAL_DEV_AUTHORIZATION_BYPASS=NO
LOCAL_DEV_MUST_USE_REAL_SYNTHETIC_USERS_MEMBERSHIPS_ROLES_AND_TENANTS=YES
SHARED_INTERNAL_ENVIRONMENT_REQUIRES_REAL_OIDC=YES
```

Le mode local/test simplifie l'entrée seulement. La fondation M1.1 locale est livrée, D par la [PR #127](https://github.com/Qamrito-90/ritomer/pull/127). La preuve intégrée de candidate-05 reste datée du 03.10.2026, avec les limites de la [spec 046](specs/done/046-authenticated-session-foundation-v1.md). Memberships, rôles, contrôles serveur et isolation tenant restent effectifs. M1 est terminé pour le [parcours du comptable](docs/product/v1-plan.md#bilan-de-m1), avec M1.2 qualifiée en non-production.

M3 est terminé dans le périmètre du dossier synthétique. Depuis la carte, le comptable peut enregistrer sa décision et relire l’historique de la mission. Son accord laisse le compte libre. La [spec 050](specs/done/050-m3-agent-missions-v1.md) est archivée. [Bilan de M3](docs/product/v1-plan.md#bilan-de-m3)

La PR 140 a livré l’espace de closing. Les 96 décisions UX ont été vérifiées sur données synthétiques avec M3 simulé. La spec 051 et sa matrice sont archivées. [Bilan de clôture UX96](specs/done/051-closing-workspace.md#bilan-de-clôture)

La PR 142 a livré M4-P2 sur `main`. Depuis la fiche du compte, le comptable applique la proposition d’une mission, corrige sa cible ou rejette. Il retrouve ensuite sa décision et l’affectation courante. Le parcours a été qualifié sur six comptes synthétiques avec le simulateur local. [Bilan de 052](specs/done/052-m4-mapping-assistant.md#bilan-de-m4-p2)

Le 23 décembre 2026, la qualification Google de [M5.1](specs/done/053-shared-m4-decision.md) a été acceptée en non-production. Après remplacement de l’instance applicative et reconnexion, les deux comptables ont retrouvé leurs décisions et l’état des affectations dans leurs dossiers synthétiques respectifs.

Le 29 décembre 2026, [M5.2](specs/done/054-internal-alpha-hardening.md) a achevé la qualification de [l’alpha interne](docs/product/product-roadmap.md#m5--internal-alpha-hardening) sur ces deux entreprises. Après restauration de V29, dix missions consécutives ont été vérifiées. Pendant la désactivation des missions, le comptable a poursuivi le travail manuellement. Une mission distincte a confirmé la reprise.

### IA, agent et MCP

```text
OPENAI_FIRST=YES
PROVIDER_ABSTRACTION_FROM_DAY_ONE=YES
ONE_BOUNDED_AGENT_FIRST=YES
MULTI_AGENT_SWARM_NOW=NO
READ_ONLY_TOOLS_BY_DEFAULT=YES
HUMAN_CONFIRMATION_BEFORE_MUTATION=YES
DIRECT_MODEL_DATABASE_ACCESS=NO
```

Le [catalogue partagé et le serveur MCP local](docs/product/product-roadmap.md#model-context-protocol) réutilisent la projection du mapping. Le [guide de lancement](runbooks/local-dev.md#055--serveur-mcp-local) décrit le test isolé sans appel de modèle.

### Site public

```text
PRODUCT_FIRST=YES
PUBLIC_WEBSITE_AFTER_STABLE_INTERNAL_ALPHA=YES
PUBLIC_WEBSITE_BEFORE_EXTERNAL_BETA=YES
```

Le site M7 attend une alpha stable, des captures produit réelles, un slice IA-native fonctionnel, un positionnement stable, des formulations sécurité honnêtes et un chemin de démo répétable.

## Invariants techniques V1

- monolithe modulaire Kotlin/Spring Boot ;
- PostgreSQL et cible Cloud SQL for PostgreSQL ;
- cible plateforme Google Cloud / Cloud Run en `europe-west6` ;
- multi-tenancy stricte et audit append-only ;
- REST first ; GraphQL seulement si un coût réel de composition frontend le justifie ;
- sorties IA structurées, preuves, evals, observabilité, feature flags et mode dégradé.

## Principes d'exécution backend
- le backend reste PostgreSQL-first avec Flyway
- la cible de production est Cloud SQL for PostgreSQL
- la cible plateforme V1 est Google Cloud, Cloud Run depuis le code source, prod en `europe-west6`
- le développement local ne requiert ni Docker, ni Docker Compose, ni Testcontainers
- `cd backend && ./gradlew test` doit rester exécutable sans Docker ni base PostgreSQL
- les tests PostgreSQL réels sont opt-in via `cd backend && ./gradlew dbIntegrationTest`
- référence décisionnelle : `docs/adr/0006-postgresql-cloud-sql-no-docker-v1.md`

## Développement local et session M1.1D

Les tests sans DB et les builds restent exécutables séparément dans `backend` (`.\gradlew.bat test`, `.\gradlew.bat windowsTest`, `.\gradlew.bat build`) et `frontend` (`pnpm test:ci`, `pnpm lint`, `pnpm build`). Ils ne prouvent pas le parcours intégré.

Le parcours canonique local validé sur candidate-05 est session serveur + cookie opaque : un Vite `http://127.0.0.1:5173`, proxy `/api` vers `http://127.0.0.1:8080`, sans injection bearer ni réécriture de cookie ou d'Origin. Le profil `local` active cette frontière ; aucun HMAC n'est requis. `application-dev.yml` conserve la compatibilité bearer backend explicitement séparée.

Le démarrage intégré appartient exclusivement au rail existant en campagne D : bootstrap gardé avant Flyway, seed puis backend, Vite provisoire puis harness à deux jars, preuves navigateur, arrêt attesté, targeted/full puis cleanup. Voir [le runbook](runbooks/local-dev.md) et [la spec 046 Done](specs/done/046-authenticated-session-foundation-v1.md). Ne pas remplacer ce cycle par des commandes `bootRun`, seed ou `dbIntegrationTest` autonomes.

Le code et les tests offline ne valent ni Preflight, ni preuve PostgreSQL, ni QA navigateur. Ces exécutions nécessitent leurs objets, commandes et autorisations sensibles exacts. Les tests offline utilisent des valeurs fictives. La campagne locale D lit uniquement `C:\dev\ritomer-local-secrets\postgres-test.env`, configuré une seule fois sans écrasement avec le mot de passe de test existant ; voir le [runbook](runbooks/local-dev.md). Ce fichier est une donnée littérale hors Git, jamais un script ni une configuration de production. [backend/.env.example](backend/.env.example) reste une référence non exécutable.

## État présent M1.1

Les quatre slices A/B/C/D accomplissent l'outcome M1.1 local/synthétique ; D est livré par la [PR #127](https://github.com/Qamrito-90/ritomer/pull/127), squash `3d1fad45cf930f446aba50d2e328958cfb1d812a` du 04.10.2026. 046 et 047 sont classées Done. L’usage externe et la production restent hors du périmètre qualifié. Les records C1-04/C2-04 et ceux de delivery/merge de #127 restent consommés ; aucune autorisation nouvelle n'en découle.

## Socle M1.2 livré et qualification Cloud interne

La PR #130 a livré le socle qualifié localement. La [PR #131](https://github.com/Qamrito-90/ritomer/pull/131) a intégré le complément qualifié en non-production. Celui-ci utilise une image commune
serveur/opérateur, une garde avant logs/beans et une recette corrélée par requête.
Les opérations Cloud restent liées à leurs objets exacts et records privés ;
aucun `bootRun` ou opérateur autonome n'est une autorisation d'exécution.

`shared-internal` est exclusif, exige une origine HTTPS canonique, un client OIDC configuré, la session et un frontend embarqué. Admission par binding issuer/subject vers une identité existante, jamais par email ; aucune auto-inscription. Le profil local reste séparé. Le bootstrap partagé ne permet aucun login local ou fallback legacy ; le bouton Google est une navigation native. Aucun token Google n'est sauvegardé dans la session.

Packaging explicite, après `pnpm build` depuis `frontend` :

```powershell
# Depuis backend ; assemblage seulement, aucun déploiement ni accès DB.
.\gradlew.bat bootJar -PbundleFrontend=true --no-daemon
.\gradlew.bat bootJar --no-daemon
```

Le second build standard doit être sans assets résiduels et reste indépendant de Node. Les attentes historiques sont alignées sur V1–V11. La campagne locale M12 du 07.10.2026 a réussi : 13 ciblés inclus dans les 55 historiques, puis 5 cas M12, sans échec, erreur ou skip ; cessation et nettoyage attestés. Ses records sont clos. Ce résultat n'autorise aucune nouvelle exécution DB, Google réel ou delivery ; voir le runbook pour l'objet exact et les limites.

La cible réutilise **une seule instance SQL existante**, avec base logique dédiée et réseau privé. Le modèle du plan du 08.10.2026 provisionne DNS, Jobs et trafic privé : **65,06 CHF / 30 jours**, sous hypothèses historiques de prix/volumes, dans 100 CHF incluant 5 CHF de cessation. Ni facture ni plafond garanti. Aucune suppression à J30 programmée. Voir [ADR 0008](docs/adr/0008-shared-google-oidc-jdbc-session.md), [contrat DB](contracts/db/shared-oidc-session-v1.md) et [runbook M1.2](runbooks/m1-2-shared-nonproduction.md).

## État de séquencement et historique

Le bloc suivant décrit la rebaseline M0, antérieure à la création de 046 ; il ne décrit pas le présent.

```text
M0_STATUS=DONE_CANONICAL_ROADMAP_REBASELINE
NEXT_MILESTONE=M1_AUTHENTICATED_PRODUCT_SHELL
ACTIVE_SPEC=AUCUNE
ACTIVE_SPEC_COUNT=0
SPEC_046=ABSENT
M1_IMPLEMENTATION_AUTHORIZED=NO

042=BACKLOG_OR_HISTORICAL_NOT_EXECUTABLE_AS_CURRENT_RAIL
043=TERMINALLY_CLOSED_STOPPED_INCONCLUSIVE
043C_R1_R2=NOT_EXECUTED
043C_MUST_NOT_RESUME=YES
PR114=FORENSIC_ONLY
044=DONE_DOCS_ONLY
045=DONE_DOCS_ONLY
EXTERNAL_ACTIVITY_READINESS=NO
X_01_STATUS=BLOCKING_EXTERNAL_ACTIVITY
```

La [spec 042](specs/backlog/042-controlled-ai-mapping-runtime-pilot-v1.md) reste en backlog et n'est pas le rail exécutable de la roadmap actuelle. Ses artefacts historiques utiles restent disponibles, mais aucun ancien candidat provider, retry ou gate ne vaut activation M2.

La [spec 043 terminale](specs/done/043-controlled-fiduciary-pilot-readiness-v1.md) conserve les preuves : 043a demeure livré, 043b demeure une simulation locale synthétique validée et 043c s'est arrêté avec un résultat inconclusif. R1/R2 n'ont pas été exécutés, PR #114 reste forensique et la clôture 043 n'a émis aucune autorisation suivante.

La [spec 044](specs/done/044-design-partner-readiness-v1.md) et la [spec 045](specs/done/045-design-partner-research-protocol-v1.md) sont `DONE_DOCS_ONLY`. Elles ne prouvent ni recrutement, ni valeur terrain, ni readiness externe et n'autorisent aucune publication, prospection, interview, collecte, donnée réelle ou activité externe.

M0 ne crée, ne réserve et n'autorise aucune spec 046 ni aucune spec future. À cette étape, M1 était la prochaine cible à cadrer.

### Snapshot historique 043b pré-clôture

Le bloc suivant est conservé comme preuve historique uniquement. Ses statuts, commandes et recettes ne constituent aucune instruction courante et ne doivent pas être repris ou exécutés au titre de 043.

<!-- README_043_HISTORICAL_BEGIN -->
## Posture locale 043b

043b is a local single-operator two-role simulation.
It validates backend RBAC behavior under two synthetic identities.
It does not establish independent human sessions or segregation of duties.

043b est une simulation locale mono-opérateur de deux rôles.
Elle valide le comportement RBAC du backend sous deux identités synthétiques.
Elle n'établit ni deux sessions humaines indépendantes ni une séparation des fonctions.

Statut courant : `LOCAL_SYNTHETIC_SIMULATION_VALIDATED / MERGED / AI_REVIEWED / OWNER_RISK_ACCEPTED_FOR_LOCAL_SYNTHETIC_ONLY / NOT_HUMAN_SIGNED / NOT_PRODUCTION_READY / NOT_EXTERNAL_READY / NOT_SEPARATION_OF_DUTIES_PROOF`. La simulation reste `LOCAL_TWO_ROLE_SIMULATION / SINGLE_OPERATOR_CAPABLE / SYNTHETIC_ONLY / LOOPBACK_ONLY / NOT_PRODUCTION_AUTH / NOT_INDEPENDENT_ACTOR_BOUNDARY / NOT_PROOF_OF_SEGREGATION_OF_DUTIES / NOT_FOR_EXTERNAL_USE / NOT_FOR_REAL_DATA`. Les ports `5173` et `5174` restent deux contextes visuels, jamais une frontière d'identité.

Clôture factuelle du `2026-07-27` : preuves PostgreSQL dédiées, smoke local deux acteurs, contrôle navigateur sans exposition d'un header d'authentification ni JWT détecté dans les surfaces navigateur, Backend CI, Frontend CI, cleanup, merge de la PR `#103` et vérification post-merge : `PASS`.

`043c simplified rehearsal defined; execution not authorized; R1/R2 not started`.

Les tests PostgreSQL destructifs utilisent exclusivement `jdbc:postgresql://127.0.0.1:5432/ritomer_043b_test` avec le rôle `ritomer_043b_test_runner`, sur un PostgreSQL local direct et des données synthétiques. Cloud SQL Proxy, tunnel SSH et port forward sont interdits pour cette preuve.
<!-- README_043_HISTORICAL_END -->
