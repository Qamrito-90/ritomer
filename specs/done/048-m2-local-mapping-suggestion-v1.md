# 048 — Suggestion de mapping sur fournisseur simulé local

Statut : livré sur simulateur local, PR nº 134. Squash `8ed51b73953d1a779f6e4de7679e356fa1abe6d1`. Cette clôture porte sur les cinq parcours synthétiques du lot.

## Résultat et critères

Depuis le tableau de mapping d'un dossier fictif authentifié, un comptable demande une suggestion pour la ligne libre `1000 — Local Bank CHF`. Un clic déclenche un POST avec la session et le CSRF M1. Une seule requête du SDK doit parvenir au simulateur sur `127.0.0.1`, y compris lors d'un double clic. Ouvrir ou rafraîchir le dossier M2 n'envoie aucune demande de suggestion. Le parcours de simulation historique conserve son GET. Le serveur vérifie le tenant, le rôle, le dossier, la provenance synthétique et l'éligibilité de la ligne avant de préparer la requête.

Seuls le code, le libellé synthétique minimisé et les candidats admissibles sont transmis avec le prompt, le modèle et le schéma figés. Le classement attendu appartient au test. Le schéma fournisseur borne les champs et les codes permis pour chaque issue. Avant de former le read-model v2, le backend vérifie le nombre et l'identité des preuves, rejette les doublons et contrôle la cible ou le motif. Il rattache le libellé local. L'écran identifie le simulateur comme source.

- Une suggestion propose une cible du catalogue avec exactement `ACCOUNT_LABEL` et `TARGET_TAXONOMY`, revue humaine requise et empreinte locale.
- Une abstention présente un motif autorisé et uniquement `ACCOUNT_LABEL`.
- Dans les deux cas, le compte relu est libre. Le comptable peut choisir la cible et enregistrer son affectation dans le tableau manuel, puis la relire.
- Fonction coupée, timeout ou sortie invalide donnent un état explicite et laissent le mapping manuel accessible. La preuve comprend le nombre d'envois, l'usage déclaré par le simulateur et le délai. La dépense réelle est nulle.

## Périmètre de modification

Base du plan `f830ac5974b18b3dde500faaea5a27dc191c7fc0`. Risque C (IA, nouvelle dépendance). Le [record M2](../../policies/dependency-security-review-m2.md) lie l'autorisation aux chemins ci-dessous. K, T et F représentent respectivement `backend/src/main/kotlin/ch/qamwaq/ritomer/`, `backend/src/test/kotlin/ch/qamwaq/ritomer/` et `frontend/src/`.

```text
specs/active/048-m2-local-mapping-suggestion-v1.md
policies/dependency-security-review-m2.md
docs/product/v1-plan.md
docs/adr/0003-ai-gateway-evidence-first.md
docs/present/ai-cadrage-v1.md
runbooks/local-dev.md
contracts/ai/mapping-provider-output-v1.schema.json
prompts/mapping/mapping-suggestion-system-v1.md
contracts/openapi/mapping-suggestions-v2-api.yaml
backend/build.gradle.kts
backend/src/main/resources/application-local.yml
K/ai/access/MappingSuggestionInferenceAccess.kt
K/ai/infrastructure/openai/OpenAiMappingSuggestionAdapter.kt
K/mapping/application/MappingSuggestionInferenceService.kt
K/mapping/api/MappingSuggestionInferenceController.kt
K/mapping/application/MappingSuggestionV2Transformer.kt
K/mapping/api/MappingSuggestionsV2Controller.kt
K/devtools/DemoSeedLocalService.kt
F/app/ai-mapping-suggestions-panel.tsx
F/lib/api/mapping-suggestions-v2.ts
F/lib/local-feature-flags.ts
F/vite-env.d.ts
T/ai/infrastructure/openai/OpenAiMappingSuggestionAdapterTest.kt
T/MappingSuggestionInferenceApiTest.kt
T/devtools/DemoSeedLocalDatasetTest.kt
T/mapping/application/MappingSuggestionV2TransformerTest.kt
F/lib/api/mapping-suggestions-v2.test.ts
F/app/ai-mapping-suggestions-panel.test.tsx
F/app/router.manual-mapping.test.tsx
F/lib/local-feature-flags.test.ts
```

## Preuve

Capturer le trajet navigateur, backend et SDK sur un simulateur HTTP local, les deux issues, les dégradations, les refus avant envoi et la relecture du mapping après le geste humain. Conserver diff exact, résultats et revue au FEP. L'acceptation par un modèle OpenAI est une décision ultérieure.
