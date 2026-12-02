# 049 — Une demande de suggestion, un appel au plus

**Livrée sur `main` le 2 décembre 2026.** La PR nº 136 a intégré le lot Global/USD au squash `07a5937a4021fa8514606262d81c152306966bee`. M2 est clos pour le dossier synthétique qualifié. [PR nº 136](https://github.com/Qamrito-90/ritomer/pull/136) · [Bilan de M2](../../docs/product/v1-plan.md#bilan-de-m2)

## Résultat et limites

Sur le dossier fictif de 048, le comptable demande une suggestion pour la ligne libre `1000 — Local Bank CHF`. Le serveur contrôle session, CSRF, rôle, tenant, version, provenance et absence d’affectation. Le prompt, le modèle et le schéma de 048 sont épinglés. Le message utilisateur contient le code, le libellé synthétique et les 24 rubriques admissibles triées. Le classement attendu appartient à l’assertion de test.

Le POST existant renvoie le read-model v2 et, pour une tentative effectivement envoyée et tracée, deux en-têtes de provenance. La carte associe l’identifiant d’essai à la source déclarée par le serveur. Une suggestion porte ACCOUNT_LABEL et TARGET_TAXONOMY. Une abstention motivée porte ACCOUNT_LABEL seul. Le compte demeure libre jusqu’au PUT manuel du comptable.

## Essai réel du 2 décembre 2026

Lors de l’essai `67943406-7b35-4176-abd4-0256969ee014`, Ritomer a affiché la suggestion d’OpenAI Global « Cash and cash equivalents » pour le compte synthétique `1000 — Local Bank CHF`. Le compte était encore libre après l’affichage. Luis a ensuite choisi cette rubrique. L’affectation manuelle a été enregistrée puis relue dans Ritomer après rechargement et dans PostgreSQL.

OpenAI a déclaré 850 jetons (800 entrants et 50 sortants), soit un coût estimé de 0,000825 USD sur cet usage. L’autorisation de l’appel unique est consommée. L’accès réel reste désactivé par défaut. Le compte rendu local `out/m2-049-real-global-usd-seed/compte-rendu.md` relie la carte, le reçu expurgé et la relecture de l’affectation.

## Qualification locale historique · variante Global du 30 novembre 2026

Les captures de Luis établissent que `ritomer-dev` est Global. Le mandat couvre la qualification locale du POST `https://api.openai.com/v1/chat/completions`, avec une clé factice et interception du transport. La carte affiche « OpenAI Global », « OpenAI Europe » ou « simulateur local » selon la source observée. L’UUID, la destination et l’empreinte du corps doivent concorder avant émission. Le budget Global est de 0,21 USD de crédits API. Avant émission, le serveur borne les 272 000 jetons entrants et les 256 sortants à 0,205152 USD au tarif Standard du modèle épinglé. Un budget insuffisant, un ancien mandat CHF ou un tarif manquant ou différent bloque l’envoi. Le reçu Global indique la devise USD, la borne et le coût estimé sur l’usage observé. Si l’usage ou le tarif de la réponse manque, le coût reste inconnu. Le corps SDK est limité séparément à 65 536 octets. Le budget de cette qualification est de 0 USD et zéro appel API fournisseur. `SENSITIVE_EXECUTION_AUTHORIZED=NO`.

## Vérifications des mandats locaux antérieurs à l’essai réel

Le seed local `m2-bank` initialise un import équilibré d'une seule ligne, `1000 — Local Bank CHF`, sans mouvement ni affectation. Cette ligne unique satisfait le contrôle de provenance du scénario. La qualification du 2 décembre 2026 porte sur le JAR corrigé, PostgreSQL 17.11 et le simulateur local. Un clic vers OpenAI Global exige une nouvelle autorisation liée au JAR corrigé.

- Consommer un UUID d’autorisation par création exclusive d’un marqueur sur un disque persistant avant l’envoi. Deux POST concurrents, un timeout après réception et un redémarrage avec le même état laissent le compteur fournisseur à un. Une borne de coût inconnue ou excessive interdit l’envoi.
- Éprouver sur 127.0.0.1 le vrai SDK, les deux issues, les dégradations, les refus d’accès, l’absence d’affectation et la relecture après choix humain. Le délai fournisseur est de 30 s et celui du seul POST navigateur de 35 s.
- Relever source, UUID, empreintes, modèle vérifié, usage déclaré et délais. Conserver le coût inconnu quand l’usage manque. Le GET historique conserve son parcours de simulation.
- Examiner séparément le diff final et les preuves. Toute ouverture réelle exige une décision ultérieure liée à un artefact exact, à son empreinte, à l’environnement et à la commande.

Le mandat de Luis du 29 novembre à 11:16:58 UTC couvre l’implémentation locale et le simulateur. Budget partagé de 48 heures calendaires, revue comprise. Échéance le 1er décembre à 11:16:58 UTC. Zéro appel fournisseur et 0 CHF. [Décision et conditions d’activation](../../policies/ai-provider-readiness-record-049.md)
