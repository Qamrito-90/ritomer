# ADR 0003 — AI Gateway evidence-first

## Statut
Accepté

## Décision
Introduire une AI Gateway dès le départ via des ports applicatifs stables. Démarrer in-process avec Spring AI si possible. N’extraire vers Python que sur trigger explicite.

Pour le [lot local 048](../../specs/active/048-m2-local-mapping-suggestion-v1.md), le module `ai` utilise le SDK Java officiel derrière `ai::access`. Le SDK transmet le schéma strict et fournit le modèle, la fin de génération et l'usage renvoyés par le simulateur. Le transport borne la réponse avant analyse et empêche un second envoi du POST. Cette décision porte sur la boucle locale. [Revue de dépendance](../../policies/dependency-security-review-m2.md)

## Invariants
- structured outputs obligatoires pour les capacités critiques
- human-in-the-loop obligatoire
- logs, evals, model pinning, prompt pinning
- pas d’écriture directe en base par l’IA

## Triggers d’extraction Python
- OCR / tables PDF centraux
- besoin GPU / modèles locaux
- batch IA lourd
- cycle de déploiement IA indépendant nécessaire
