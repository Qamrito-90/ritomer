# 051 — Espace de closing

## Objectif et base

Mettre en œuvre le registre UX du 3 décembre 2026, séquence 24, dans le produit Ritomer. La matrice voisine conserve la décision, son critère de recette, les sources et la progression des 96 points. Elle distingue l’inspection du code de la preuve d’exécution.

Base : `022577b5403e4ab2e2bc6ffad3d548d97f15a37f`. La PR 138 est intégrée. L’accord d’une mission M3 conserve le compte libre. Archive de référence SHA-256 `e68b8c5ed4bb4e5560102d7d74000a8060f119afa92c9cb4735a659ed0914ca7`.

## Séquence de réalisation

1. Réorganiser le portefeuille et l’espace dossier. Conserver les services existants pendant le déplacement des vues. Tester accès direct, navigation, changements de dossier, clavier et affichage étroit.
2. Prévisualiser la balance avec le parseur serveur, comparer à la version active et confirmer sur la même base. Raccorder le mapping et les propositions au compte sélectionné. Qualifier les changements collectifs et la succession des exercices.
3. Enregistrer les écritures annuelles et leurs contrepassations dans le journal. Propager les soldes ajustés aux états et aux justifications sur la même base.
4. Relier pièces, versions, rubriques et décisions à des objets uniques. Conserver les archives et les décisions prises sur une ancienne base.
5. Consolider la revue et expliciter les conditions et le contenu réel des packs. Qualifier les parcours transversaux et les captures sur le candidat stabilisé.

## Contrôles et enveloppe

Risque global C selon le registre, notamment pour les données financières, l’audit et les migrations. Le budget additionnel partagé depuis réception du mandat est de 0 CHF. Estimation de réalisation de l’ensemble avant qualification : 20 à 40 jours-personne à réviser après les premiers contrats. Le dépôt ne contient pas de spec active antérieure au démarrage. Une seule spec suit les incréments locaux.

Records pré-code du 3 décembre 2026 : `UX96-A-PRECODE-20261203` pour l’organisation des vues, `UX96-I-PRECODE-20261203` pour l’aperçu de balance. Le mandat local couvre les tests ordinaires et les corrections dans les fichiers examinés. Chaque migration ou campagne sur base jetable suit son propre examen. Les résultats d’implémentation et de recette sont portés par la matrice et le Fresh Evidence Pack.

## Incréments et qualification locale

- A et A1 — navigation des sept étapes, portfolio, états et sélecteurs de parcours existants. Records `UX96-A-PRECODE-20261203` et `UX96-A1-SELECTEURS-20261203`.
- I — précontrôle serveur, association des colonnes, comparaison et confirmation sous verrou. Record `UX96-I-PRECODE-20261203`.
- M1 et M2 — détail du compte, montants exacts, affectation collective transactionnelle et audit. Records `UX96-M1-PRECODE-20261203` et `UX96-M2-PRECODE-20261203`.
- AI1 et W1 — assistance dans le contexte du compte, index des justifications et des pièces fondé sur les contributeurs retournés par le serveur. Records `UX96-AI1-PRECODE-20261203` et `UX96-W1-PRECODE-20261203`.
- R1/E1 — file de revue, correction, présélection de la pièce, prérequis de génération et téléchargement des anciennes versions. Record `UX96-RE1-PRECODE-20261203`.
- J0 et J1A — domaine d’ajustement, révisions JDBC de brouillon et aperçu sur un cluster local explicitement isolé. Records `UX96-J0-PRECODE-20261203`, `UX96-J1A-PRECODE-20261203` et `UX96-CONTRACT-SESSION-20261203`.
- La recette JOURNAL_JDBC/1.0 de J1A porte sur le JAR figé `ABF450382FAD9B12C0B2846F676B291C18E0DF361A56B9D034D9C5F5BDA28DAE` et le script `FE9FAC021E597D8FFD5A5B8257E0A1477F31A1F206270E3D88205732C462DB15`. Décision de Luis `LUIS-UX96-J1A-JDBC-01`, une seule invocation, résultats conservés dans le dossier de preuves local.
- J1A — recette JDBC unique réussie sur PostgreSQL 17, deux révisions et deux audits retrouvés après redémarrage. Nettoyage confirmé indépendamment à 14:36:49 UTC.
- J1B — commandes internes pour appliquer, contrepasser et préparer sur une base versionnée. Record UX96-J1B-PRECODE-20261203. J1C1 — projections ajustées, record UX96-J1C1-PRECODE-20261203. UI2 — consultation des sources d’un poste, totaux du journal et navigation annexe, record UX96-UI2-PRECODE-20261203.

## Décisions de Luis du 3 décembre

- UX96-OWNER-P83 — APPROVE. Sur la base courante, le réviseur habilité peut conclure après résolution des contrôles bloquants et des corrections demandées. Les observations informatives restent visibles.
- UX96-OWNER-P88 — APPROVE. Une ouverture de révision après remise requiert le rôle MANAGER ou ADMIN et un motif. Les droits ordinaires de préparation et de revue s’appliquent ensuite. Le pack d’origine reste consultable.

Ces décisions portent sur le comportement du logiciel candidat local. La première recette PostgreSQL, JOURNAL_JDBC/1.0, a qualifié le brouillon J1A. Les campagnes intégrées ci-dessous portent sur les parcours suivants.


## Incréments du candidat local

Le dossier présente les sept étapes et conserve un accès aux exercices liés, aux contrôles et à la synthèse. Le portefeuille reprend les critères et la page dans le même contexte authentifié. Une bascule de fiduciaire sollicite un nouveau profil autorisé. L’aperçu d’import prépare les colonnes et la devise, compare la balance active et conditionne la confirmation par l’empreinte des octets. Les montants ajustés et leurs sources suivent la version d’import correspondante.

Le journal enregistre des brouillons révisables, des écritures appliquées, des contrepassations, des remplacements et des déclarations de préparation. Les états, les justifications, la conclusion de revue et le pack portent une base qualifiée. La version d’un brouillon existant est immuable. Un changement de présentation reste distinct d’une décision comptable. Le bilan et le résultat montrent les comparaisons disponibles selon la période, la devise et le référentiel effectifs.

Les nouvelles capacités serveur sont optionnelles sur le profil local. Leur activation correspond aux contrats OpenAPI de ce candidat. Les tables et extensions V13 à V27 appartiennent aux emplacements Flyway spécifiques de ces capacités. Les données de la base existante restent hors de la campagne de recette. Le catalogue de mapping v2 contient 39 cibles et dix sections, sans parent ouvert à une extension locale. La commande de présentation ne peut permuter que les membres d’une seule fratrie.

La bibliothèque conserve les versions binaires, leurs empreintes et les rattachements. La demande de correction est rattachée à une soumission identifiable quand l’audit l’établit. Les notes déjà persistées en brouillon utilisent une sauvegarde conditionnelle sur le statut et l’empreinte relus. Les autres décisions conservent une commande humaine explicite. La bibliothèque, la revue et l’historique restent bornés à la fiduciaire et au dossier autorisés.

La matrice `051-decisions.json` conserve chaque critère de la passation. Les reçus navigateur précisent la résolution, les données HTTP simulées, les assertions et la révision de l’interface utilisée. La recette JDBC intégrée 1.0 a confirmé les premiers actes sur PostgreSQL jusqu’au refus d’une décision documentaire invalide. Les reçus JDBC et le diff binaire exact sont regroupés dans `out/ux96/`.

Le 3 décembre, CLOSING_JDBC/1.1 a vérifié le parcours PostgreSQL depuis l’import jusqu’à N+1, y compris la contrepassation, le redémarrage et les archives immuables sur le JAR 451B8D0E… avec V1–V11 et V13–V26. V27 ajoute une preuve facultative de pertinence par rubrique à la date réelle de sa revue. Les anciennes commandes et la conclusion du dossier restent liées à leur version stricte.

CLOSING_JDBC/1.2 a ensuite vérifié V27 sur le JAR E2864637… : relecture du rejet par son auteur, deux réimports, revue d’origine conservée pour la rubrique inchangée, commande périmée refusée et état persistant après redémarrage. Les deux ports de test ont été libérés et la racine dédiée supprimée. Le transfert de la provenance de revue vers un nouveau ZIP sur une base équivalente est testé séparément lors de la génération de l’archive.

## Correctifs du 4 décembre 2026

La revue du patch du 3 décembre a rouvert la qualification du parcours commun M3 et UX96. Le mandat local UX96-CORRECTIFS-20261204 couvre le maintien des brouillons, P37, P63, P88 et l’activation conjointe des capacités du dossier. Les campagnes précédentes conservent leurs objets et leurs résultats. Le FEP rapproche chaque preuve de l’artefact concerné.

Une pièce peut modifier la base d’une note à reprendre pendant sa saisie. Le texte local et celui qui vient d’être relu restent consultables. La personne peut abandonner sa saisie ou l’enregistrer explicitement sur la nouvelle base. Une demande de correction sur une autre rubrique conserve son texte local. Le compte sélectionné héberge sa proposition. La recherche de la bibliothèque filtre directement les pièces. Une modification des propriétés du dossier archivé exige d’abord sa réouverture motivée.

## Bilan de clôture

La [PR 140](https://github.com/Qamrito-90/ritomer/pull/140) a livré l’espace de closing sur `main` au commit `c9acb0ef39878c9c35694cc9e45271e366b3ca0d`. Les 96 décisions de la [matrice archivée](051-decisions.json) ont le statut `VERIFIE` dans le périmètre local. La recette intégrée du 4 décembre 2026 a exercé les quatre parcours ci-dessous dans Chrome avec M3 simulé, sur données synthétiques et sur le même cluster PostgreSQL. Les 92 autres décisions conservent les preuves référencées dans la matrice.

| Décision | Résultat observé |
| --- | --- |
| P40 · Décision et affectation | Une décision périmée a reçu un refus HTTP 409. Après accord comme après rejet, le compte 1000 est resté libre. Le préparateur l’a ensuite affecté explicitement. L’affectation a été relue après rechargement. |
| P41 · Reprise de mission | Après navigation puis redémarrage du backend, la même mission en attente a été retrouvée avec sa proposition et sa révision 5, sans nouvel envoi. Sur une autre mission, le serveur a confirmé l’annulation demandée. |
| P88 · Révision après remise | Le dossier archivé a conservé sa période après le refus du PATCH (409). Le préparateur s’est vu refuser la réouverture (403). Après réouverture motivée par l’administrateur et revue de la correction, le nouveau pack contenait la période corrigée. Le pack initial était toujours téléchargeable à l’identique. |
| P95 · Reprise du travail et retrait d’accès | Le brouillon du journal a été retrouvé après rechargement. Le texte modifié d’une note « À reprendre » a été conservé après le dépôt du PDF, enregistré puis relu. Après retrait du droit, la lecture du dossier a reçu un 401, le dossier a disparu de l’écran et le navigateur n’a émis aucune mutation protégée. |

La qualification porte sur la configuration locale et les rôles exercés. Le fournisseur réel était désactivé. La validation professionnelle en fiduciaire demeure ouverte. M4, le Mapping Assistant, est le prochain jalon à cadrer.
