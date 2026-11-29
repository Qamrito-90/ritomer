# 049 — Une demande de suggestion, un appel au plus

## Résultat et limites

Sur le dossier fictif de 048, le comptable demande une suggestion pour la ligne libre `1000 — Local Bank CHF`. Le serveur contrôle session, CSRF, rôle, tenant, version, provenance et absence d’affectation. Le prompt, le modèle et le schéma de 048 sont épinglés. Le message utilisateur contient le code, le libellé synthétique et les 24 rubriques admissibles triées. Le classement attendu appartient à l’assertion de test.

Le POST existant renvoie le read-model v2 et, pour une tentative effectivement envoyée et tracée, deux en-têtes de provenance. La carte associe l’identifiant d’essai à la source déclarée par le serveur. Une suggestion porte ACCOUNT_LABEL et TARGET_TAXONOMY. Une abstention motivée porte ACCOUNT_LABEL seul. Le compte demeure libre jusqu’au PUT manuel du comptable.

## Vérifications

- Consommer un UUID d’autorisation par création exclusive d’un marqueur sur un disque persistant avant l’envoi. Deux POST concurrents, un timeout après réception et un redémarrage avec le même état laissent le compteur fournisseur à un. Une borne de coût inconnue ou excessive interdit l’envoi.
- Éprouver sur 127.0.0.1 le vrai SDK, les deux issues, les dégradations, les refus d’accès, l’absence d’affectation et la relecture après choix humain. Le délai fournisseur est de 30 s et celui du seul POST navigateur de 35 s.
- Relever source, UUID, empreintes, modèle vérifié, usage déclaré et délais. Conserver le coût inconnu quand l’usage manque. Le GET historique conserve son parcours de simulation.
- Examiner séparément le diff final et les preuves. Toute ouverture réelle exige une décision ultérieure liée à un artefact exact, à son empreinte, à l’environnement et à la commande.

Le mandat de Luis du 29 novembre à 11:16:58 UTC couvre l’implémentation locale et le simulateur. Budget partagé de 48 heures calendaires, revue comprise. Échéance le 1er décembre à 11:16:58 UTC. Zéro appel fournisseur et 0 CHF. [Décision et conditions d’activation](../../policies/ai-provider-readiness-record-049.md)
