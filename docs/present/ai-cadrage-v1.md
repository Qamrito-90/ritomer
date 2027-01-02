# IA Cadrage V1

## Role du document

Ce document est la synthese canonique de la verite IA du present pour la V1 executable.

Il ne remplace ni la vision IA, ni le playbook IA, ni les contrats et garde-fous IA du repo. Il fixe ce qui est active, prepare, differe et hors scope maintenant.

## Ce qui est vrai maintenant

Le [catalogue M6.1](../../specs/done/055-mcp-unmapped-accounts.md) propose une lecture déterministe, appelable directement en Kotlin. Codex local peut appeler la même capacité par MCP sur données synthétiques. Les libellés restent des données sans autorité. Un mapping complet ne certifie jamais le bouclement. Aucun modèle n’intervient dans cette lecture.

Pour [M6.2](../../specs/active/056-mcp-balance-preparation.md), `get_balance_preparation` restitue le statut du dossier, la version courante, les compteurs total et non affecté et la prochaine étape indiquée par Controls. Sans import, version et mapping valent `null`. Un dossier archivé ne suggère aucune action. L’étape ne vaut jamais autorisation. La lecture exclut les données financières détaillées.

Sur le dossier M4 synthétique, la mission prépare une proposition versionnée ou une abstention sur le simulateur M2. La décision humaine est liée à cette proposition et à sa preuve. La qualité d’un modèle réel sur le corpus reste à mesurer. [Spec 052](../../specs/done/052-m4-mapping-assistant.md)

Le profil partagé de [M5.1](../../specs/done/053-shared-m4-decision.md) utilise le même corpus synthétique de six comptes. Le simulateur vérifie l’empreinte de la requête et répond localement, sans appel au fournisseur. Seul le comptable décide de l’affectation.

- M1 a livré le parcours authentifié du comptable. M2 a atteint son résultat sur le dossier synthétique qualifié. [Bilan de M2](../product/v1-plan.md#bilan-de-m2)
- M3 a livré sur `main` un agent borné à deux outils de lecture et à une tentative au plus sur le simulateur M2. Sur le dossier synthétique, le comptable retrouve la proposition sourcée et sa décision après rechargement. Son accord laisse le compte libre. Les lectures passent par les services métier. Le modèle n’accède jamais directement à la base. [Bilan de M3](../product/v1-plan.md#bilan-de-m3)
- Ce cadrage ne constitue aucune autorisation. Les etats de review, delivery, merge, decision owner et autorisation vivent uniquement dans les Evidence Packs, la pull request et les records specialises.
- Le coeur metier reste deterministe, tenant-scoped, audit-ready et utilisable sans IA.
- `030` livre une capacite de mapping assiste no-provider, evidence-first et human-in-the-loop.
- La capacite livree expose des suggestions structurees de mapping, des preuves visibles et une decision humaine unitaire `ACCEPT`, `CORRECT` ou `REJECT`.
- Le mapping manuel et le backend restent l'autorite metier : l'IA suggere, mais ne valide pas et n'applique jamais seule un mapping.
- L'IA entre via le backend et des ports applicatifs stables, pas par des appels modele directs depuis le frontend.
- Le [lot 048](../../specs/done/048-m2-local-mapping-suggestion-v1.md) est livré. Il a qualifié la demande du comptable via le SDK Java OpenAI et l’affichage de la provenance sur simulateur local, pour une dépense fournisseur de 0 CHF.
- Le 2 décembre 2026, Ritomer a affiché la suggestion réelle d’OpenAI Global « Cash and cash equivalents » pour le compte synthétique « 1000 — Local Bank CHF ». Le compte est resté libre après l’affichage. L’affectation a été enregistrée après le choix du comptable. L’autorisation de cet essai unique est consommée. Les destinations Europe et Global restent désactivées par défaut. La PR nº 136 a livré 049 sur `main`. [Résultat de l’essai 049](../../specs/done/049-m2-openai-single-call-v1.md#essai-réel-du-2-décembre-2026) · [PR nº 136](https://github.com/Qamrito-90/ritomer/pull/136)
- Toute capacite IA metier du present ou du futur proche doit rester evidence-first, structured-output et human-in-the-loop.
- Aucune ecriture directe en base par l'IA n'est autorisee.
- Le produit doit continuer a fonctionner si l'IA est indisponible.
- `029` livre des surfaces frontend de confiance E2E, pas une capacite IA : aucune IA runtime, aucune redaction IA d'annexe, aucune decision automatique et aucune action engageante sans revue humaine.
- La minimal annex preview exposee par `029` reste un read-model deterministe prepare pour revue humaine ; elle n'est pas une annexe redigee ou approuvee par IA.
- La premiere capacite IA livree est le mapping assiste no-provider : elle n'active ni provider IA reel, ni modele reel, ni SDK, ni prompt runtime actif, ni cout provider, ni appel reseau IA.
- Les artefacts `030d` et `042` restent des preuves historiques ou de backlog. Ils ne constituent pas le rail executable de M2, n'activent aucun provider et ne rendent pas les evals candidates autoritatives.
- Le read-model public de mapping expose `accountLabel` depuis la ligne originale tenant-scoped ; la frontiere interne `ai::access` utilise `sanitizedAccountLabel` minimise et ne remplace pas le contrat public.
- Le repo porte les artefacts vivants de gouvernance IA : schema contractuel, prompt guardrail, evals, retrieval policy, runbook d'incident, readiness policy, readiness record et dependency/security review.

## Trajectoire IA approuvee, non livree

- La [revue du SDK pour 048](../../policies/dependency-security-review-m2.md) portait sur le transport simulé. Au-delà de l’essai ponctuel de 049, toute nouvelle exécution réelle exige une autorisation distincte.
- Aucun provider, secret, SDK, appel reseau, agent runtime, runtime MCP ou multi-provider n'est active par M0.

## Ce qui est explicitement hors scope maintenant

- assistant conversationnel comme interface primaire du produit
- agent autonome qui modifie des donnees metier sans validation humaine
- sortie texte libre interpretee implicitement par le systeme
- appel modele direct depuis le frontend
- RAG ou vector store deploye par principe sans cas d'usage valide
- orchestration multi-agentes complexe dans le produit courant
- requirement GraphQL pour activer l'IA
- service IA dedie obligatoire dans la V1 courante
- redaction IA runtime d'une annexe
- activation permanente d’un service IA externe ou nouvel envoi au fournisseur sur l’autorisation consommée de 049
- client MCP intégré, serveur distant, données réelles via MCP, second fournisseur actif et orchestration multi-agentes
- decision automatique ou approbation par IA d'un acte comptable, reglementaire ou financier

## Decisions non negociables du present

- Deterministic core first.
- Human-in-the-loop obligatoire sur toute action critique.
- Evidence-first sur toute suggestion utile au metier.
- Structured outputs obligatoires des qu'une sortie IA influence une decision ou un flux.
- Scoping tenant strict et aucune fuite cross-tenant.
- Model pinning, prompt pinning, evals et logs obligatoires.
- Feature flag et mode degrade obligatoires pour toute activation IA reelle.
- Les donnees sensibles ne partent pas en clair vers des services IA externes.
- Le mapping assisté `030` reste sans fournisseur. M2 suit un périmètre distinct. `042` reste en backlog.
- Le mapping manuel reste l'autorite metier durable.

## Artefacts vivants detailles du repo

- `docs/adr/0003-ai-gateway-evidence-first.md`
- `docs/product/product-roadmap.md`
- `docs/product/v1-plan.md`
- `contracts/ai/mapping-suggestion.schema.json`
- `contracts/openapi/mapping-suggestions-api.yaml`
- `contracts/db/mapping-suggestion-decision-v1.md`
- `prompts/guardrails/system-fr.md`
- `evals/mapping/README.md`
- `knowledge/retrieval-policy.md`
- `runbooks/ai-incident-response.md`
- `policies/ai-provider-readiness.md`
- `policies/ai-provider-readiness-record-030d1.md`
- `policies/dependency-security-review-030d1.md`
- `docs/ui/ui-foundations-v1.md`
- `specs/done/029-pilot-closing-workflow-e2e-confidence-hardening-v1.md`
- `specs/done/030-ia-mapping-assiste-suggestion-review-v1.md`
- `specs/backlog/042-controlled-ai-mapping-runtime-pilot-v1.md`
- `specs/done/043-controlled-fiduciary-pilot-readiness-v1.md`
- `specs/done/044-design-partner-readiness-v1.md`
- `specs/done/045-design-partner-research-protocol-v1.md`
- `specs/done/046-authenticated-session-foundation-v1.md`
- `docs/vision/ai-native.md`
- `docs/playbooks/ai.md`

## Regle de maintenance

Mettre a jour ce document seulement si la verite IA du present change reellement, par exemple :

- activation d'une capacite IA metier dans le produit
- changement durable du premier cas d'usage IA prioritaire
- changement durable des garde-fous d'activation, de gouvernance ou d'architecture IA
- sortie d'un hors-scope IA devenu reellement actif

Ne pas y recopier integralement les prompts, evals, schemas ou Word.

## References Word sources utilisees

- `docs/reference-word/3.3-IA-Cadrage-V1.docx`

Le Word `3.3` reste globalement alignable comme snapshot, mais le present canonique du repo est porte par ce markdown et par les artefacts vivants detailles qu'il reference.

## Note de precedence

En cas d'ecart, le markdown canonique du repo prime sur le Word de reference.
