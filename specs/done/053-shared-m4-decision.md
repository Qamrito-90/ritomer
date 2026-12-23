# 053 — Décision M4 conservée sous connexion Google

## Bilan de clôture

**Terminée le 23 décembre 2026.** Le CPO a accepté la qualification fonctionnelle et opérationnelle de M5.1 en non-production. [M5 reste ouvert](../../docs/product/product-roadmap.md#m5--internal-alpha-hardening).

| Étape | Preuve obtenue |
| --- | --- |
| PostgreSQL 17 local | La migration conserve les reçus historiques. Les contrôles de droits, de concurrence et de perte de la connexion de garde confirment le refus des écritures tardives et l’absence de seconde invocation après consommation incertaine. |
| Préparation Google | La restauration V11 a été vérifiée sur une base témoin isolée avant la migration V29. Deux entreprises synthétiques disposent chacune d’un dossier et d’un import. Les propositions proviennent du simulateur. |
| Décisions et relève (9938) | Deux comptables et un réviseur se sont connectés avec Google. A a corrigé la proposition du compte 1000 et B a rejeté celle du compte 2000. Les décisions ont persisté après remplacement de l’instance applicative. |
| Reconnexions (340e) | Dans deux nouvelles sessions Google, A et B ont retrouvé les mêmes décisions sans les rejouer. Une seule affectation pour A, aucune pour B. Les trois audits concordent avec la correction, la création de l’affectation et le rejet. |
| Cessation | Sessions fermées, liaisons révoquées, droits et comptes temporaires retirés, versions temporaires des secrets désactivées. Sauvegarde V29 réussie après retrait. Job opérateur neutre et inactif. Deux lectures concordantes confirment le retour au repos de Cloud Run et de Cloud SQL. |

Les cinq connexions couvrent deux campagnes. Sur Google, chaque profil a vu le portefeuille de son entreprise. Le refus d’une lecture directe par identifiant étranger reste à démontrer sur Google. La sauvegarde finale V29 a été vérifiée sans restauration de ce point. [Conservation et précautions de reprise](../../runbooks/m1-2-shared-nonproduction.md#m51-en-non-production)

Sur le même JAR, un essai local en mémoire a vérifié les trois refus d’écriture avant décision. Les propositions étaient en attente et leurs références valides. Le service a refusé A vers B et B vers A pour défaut de portée, puis le réviseur vers A pour son rôle. Les historiques sont restés intacts, sans décision ni affectation indue. Ces écritures interdites n’ont pas été tentées sur Google.

Les sections suivantes conservent le mandat initial du 6 décembre et ses critères. Les qualifications ultérieures ont fait l’objet d’autorisations distinctes, désormais consommées.

## Mandat local M5.1

```text
OWNER_DECISION_RECORD
DECISION_ID=LUIS-M51-LOCAL-20261206
DECISION=APPROVE
DECIDED_BY=Luis Allauca
DECISION_DATE_UTC=2026-12-06, heure exacte non déterminée
AUTHORIZED_ACTION=Implémenter, tester hors ligne et faire revoir le candidat local, remettre le JAR avec frontend embarqué.
AUTHORIZED_SCOPE=Deux dossiers synthétiques isolés, deux comptables, un réviseur et reprise sans double exécution.
BOUND_OBJECT=Plan M5.1, 33 fichiers existants et six créations, base 8e7fa347f572b020621e542bf4dd2bec0e98b264
CONDITIONS=Branche locale dédiée, revue sur diff exact, FEP FULL, 14 jours calendaires, 0 CHF.
ACCEPTED_RESIDUAL_RISKS=Les propriétés PostgreSQL et Google restent à qualifier.
EXPLICITLY_NOT_AUTHORIZED=Campagnes PostgreSQL/navigateur, Cloud, infrastructure, fournisseur réel, production, commit, push, PR, publication et merge.

AUTHORIZATION_RECORD
TYPE=IMPLEMENTATION_AUTHORIZED
STATUS=YES
RECORD_ID=LUIS-M51-LOCAL-20261206
BOUND_OBJECT=Plan M5.1 et base 8e7fa347f572b020621e542bf4dd2bec0e98b264
BOUND_SCOPE=39 chemins des deux tableaux de la proposition acceptée.
CONDITIONS=Budget commun depuis l’accord du 6 décembre, coûts nouveaux 0 CHF.
DELIVERY_AUTHORIZED=NO
MERGE_AUTHORIZED=NO
SENSITIVE_EXECUTION_AUTHORIZED=NO
PRODUCTION_AUTHORIZED=NO
```

Pointage de transmission le 6 décembre 2026 à 07:28:24 UTC. Premier contrôle à 07:31:08 UTC, soit 2 min 44 s depuis ce pointage. L’heure exacte du « ok » reste inconnue. Par prudence, arrêter au plus tard le 20 décembre à 00:00 UTC si elle reste inconnue.

## Sortie locale

Le comptable A corrige et le comptable B rejette dans son dossier. Le réviseur et les accès entre entreprises sont refusés. La décision et l’affectation courante restent distinctes et relisibles. Les missions historiques gardent leur sémantique. Vérifier hors ligne la relève concurrente, la perte d’acquittement de consommation, une réponse tardive et le double lancement.

Le mandat fixe 33 modifications et six créations. Les preuves du candidat doivent identifier chaque chemin, le diff complet, le JAR et les résultats sur cette version. Les preuves historiques de 047, 051 et 052 restent datées dans leurs bilans.

Le contrôle PostgreSQL préparé vérifie la chaîne V11–V29 sur base jetable, les anciens reçus, les droits effectifs, le rollback de consommation et la perte physique de la connexion de garde. Les tests ordinaires en mémoire reproduisent les ordres de passage des workers, l’expiration et la réponse tardive. Le verrou entre connexions, les droits effectifs, la migration réelle, les identités Google et la continuité sur Cloud exigent une qualification ultérieure.
