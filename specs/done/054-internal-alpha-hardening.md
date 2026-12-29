# 054 — Qualifier la répétabilité et la reprise de l’alpha interne

## Bilan de qualification

**Alpha interne qualifiée le 29 décembre 2026.** La [sortie M5](../../docs/product/product-roadmap.md#m5--internal-alpha-hardening) couvre deux entreprises synthétiques en non-production à Zurich. Le [runbook](../../runbooks/m1-2-shared-nonproduction.md#qualification-054) décrit les contrôles et les limites de l’exercice.

| Critère | Résultat |
| --- | --- |
| Récupération | Une restauration native de V29 sur une copie privée a retrouvé les deux dossiers et leurs imports, les sept tables contrôlées et les décisions de [053](053-shared-m4-decision.md) avec leurs traces. La correction de A/1000 et le rejet de B/2000 ont été conservés. |
| Répétabilité | Dix missions automatisées consécutives avec deux comptes de comptables. Cinq abstentions pour cible ambiguë sur 1098 et cinq pour preuves insuffisantes sur 1099. Une seule tentative et deux lectures par mission, sans appel à un fournisseur d’IA. |
| Isolation et sessions | Les lectures croisées et les accès interdits du réviseur ont été refusés. Après plus de 1 810 secondes, A1 a reçu successivement `SESSION_EXPIRED` et `AUTHENTICATION_REQUIRED`. B1 est resté utilisable et le comptable A a repris dans une nouvelle session A2. |
| Trois parcours personnels | Les deux lancements sur 1098 du 27 décembre ont été relus séparément. Le 29, en A2 pendant le repli, le comptable a affecté 1100 à `BS.ASSET.TRADE_RECEIVABLES`. La relecture et l’audit confirment cette saisie. |
| Résilience | Le [test de coordination](../../backend/src/test/kotlin/ch/qamwaq/ritomer/missions/SharedMissionCoordinationTest.kt) simule localement la panne après consommation. Sur Google, le trafic a basculé vers la configuration sans missions puis est revenu sur la configuration active de la même image. Une onzième mission distincte a démontré la reprise. |
| Surveillance et intégrité | Deux collectes concordantes, métriques des deux révisions et 69 tickets vérifiés. Le rapprochement SQL a retrouvé 11 missions, 11 tentatives, 55 événements et 55 audits correspondants, plus l’audit de la saisie manuelle. Les sept tables concordent avec l’état restauré après exclusion de ces seuls ajouts. |
| Cessation | À 09 h 51 en Suisse, service au repos, Job neutre, trois identités révoquées, aucune session restante et copie supprimée. Les originaux restent protégés et soumis à la [rétention](../../runbooks/m1-2-shared-nonproduction.md#rétention-et-retrait) du 12 janvier 2027. |

L’exercice ne couvre ni une panne réelle du fournisseur, ni un changement de version du code ou du schéma, ni des données réelles. La validation professionnelle et la production restent hors périmètre.

## Mandat du 23 décembre 2026

```text
AUTHORIZATION_RECORD
TYPE=IMPLEMENTATION_AUTHORIZED
STATUS=YES
RECORD_ID=LUIS-M52-054-LOCAL-20261223
BOUND_OBJECT=Plan M5.2 §§7–8, arbitrages du /goal, accord complémentaire opérateur, effdedf9fe584a02c6126ab724a2d25922378722
BOUND_SCOPE=codex/m52-internal-alpha, chemins fermés ci-dessous, préparation locale, tests hors ligne, corrections et revue
CONDITIONS=7 jours partagés dès le 23 décembre 2026 à 14:20 UTC, borne conservatrice. 0 CHF. Aucun projet Google, appel OpenAI, changement de runtime, commit, publication ou M6–8.
DELIVERY_AUTHORIZED=NO
MERGE_AUTHORIZED=NO
SENSITIVE_EXECUTION_AUTHORIZED=NO
PRODUCTION_AUTHORIZED=NO
```

Le périmètre Git comprend cette spec, son classement final sous `specs/done/` après qualification, `backend/src/test/kotlin/ch/qamwaq/ritomer/missions/SharedMissionCoordinationTest.kt`, `runbooks/m1-2-shared-nonproduction.md` et, à la clôture seulement, `docs/product/v1-plan.md`, `docs/product/product-roadmap.md` et `README.md`.

Hors Git, seuls les chemins du §7 dans `out/m52-cloud-local`, les preuves de la mission et l’opérateur dédié accepté séparément sont couverts. Les compilations et fixtures temporaires sont locales et jetables. Les sources et preuves de 053 sont immuables. Le JAR applicatif, son image, les contrats et les migrations restent inchangés.

## Critères d’acceptation

1. Restaurer le point final V29 de 340e sur une cible privée distincte, sans écriture sur l’original. Avant ouverture, retrouver les sept tables métier par empreinte, les deux dossiers et imports enregistrés, les décisions de 9938, leurs reçus et audits et la seule affectation de A. Reprendre les trois liaisons inactives uniquement sur la copie. Contrôler la cible, les droits et TLS avant tout parcours.
2. Dix nouvelles missions automatisées consécutives sur comptes libres, avec deux comptables et les contrôles du réviseur de A. Ordre fixé dans le [runbook](../../runbooks/m1-2-shared-nonproduction.md). Chaque mission doit avoir son propre UUID, une tentative distincte, deux lectures d’outils, une échéance de 15 minutes, aucune dépense externe, une abstention conforme au corpus, cinq événements avec audits concordants, aucune proposition, décision ou affectation. Relecture du compte et de la mission après chaque lancement. Un rejeu ne compte jamais. Un échec rompt la série.
   Les trois parcours personnels en session fraîche sont évalués séparément, selon l’accord de Luis du 27 décembre 2026. Les lancements A1 et B1 sur 1098 de la campagne du 27 ouverte à 15 h 32 (tickets 017/018 et 020/021) prouvent les gestes et leur relecture uniquement. Aucun crédit de série ou d’audit final pour cette campagne interrompue. Le troisième parcours exige la saisie personnelle A2 sur 1100 au repli du point 4, sa relecture et son audit.
3. Pour chaque entreprise, comparer la lecture autorisée au refus de la liste et du détail sous le dossier adverse, puis au refus de l’UUID adverse sous le dossier propre. Aucun contenu étranger ni effet métier. Tester le rôle et le sélecteur interdits. Après inactivité naturelle de A1, constater le refus et la purge du contexte, puis la continuité en A2 sans rejeu. B reste utilisable.
4. Reproduire localement une indisponibilité après consommation, contrôler les plafonds et la reprise sans seconde invocation. Sur la copie, surveiller l’état métier et les sondes, tracer l’incident d’exercice, revenir sur la révision sans missions, poursuivre manuellement sur 1100 et retrouver l’audit. Rétablir la révision active et démontrer une nouvelle mission hors série. Ce rollback qualifie deux configurations d’un même binaire. Aucun changement de version du code ou du schéma n’est testé.
5. Conserver les corrections de A/1000 et le rejet de B/2000 sans nouvelle décision, avec tous les historiques antérieurs. Rapprocher exclusivement les ajouts autorisés. Fermer identités, sessions, droits et tâches, vérifier le repos et les frais résiduels, protéger les originaux et traiter la rétention avant son échéance.

## Preuves et arrêts

Risque C pour les droits, l’isolation, l’audit et la restauration. FEP FULL sur l’objet stabilisé, revue technique distincte avant exécution sensible et nouvelle revue sur le SHA de PR si livraison autorisée. La préparation locale ne qualifie aucune opération distante. Une erreur couverte déclenche diagnostic, correction et renouvellement des preuves concernées. Toute incertitude de cible, dérive de périmètre ou absence de permission ferme l’action dépendante. Les opérations sensibles exigent des autorisations propres, liées aux octets, à l’environnement et aux commandes exactes.
