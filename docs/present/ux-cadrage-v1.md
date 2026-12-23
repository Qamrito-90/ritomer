# UX Cadrage V1

## Parcours du dossier de closing

Le portefeuille permet la recherche et le filtrage. L’ouverture d’un dossier présente la Synthèse et sept étapes. Les contrôles et la file des éléments à examiner se trouvent dans Revue. Les justifications et pièces conservent leurs décisions propres. L’annexe opérationnelle se consulte depuis États et les générations de packs sont accessibles depuis Export.

Le nouvel import utilise un aperçu serveur. La confirmation de la version attendue et des octets vérifiés intervient avant enregistrement. L’affectation collective préserve l’ensemble de la sélection en cas de conflit. Le journal de bouclement dispose d’une configuration locale dédiée pour l’édition et la simulation des brouillons. La [matrice de la spec 051](../../specs/done/051-decisions.json) rattache chacune des 96 décisions vérifiées à son critère de recette et à ses preuves.


## Role du document

Ce document est la synthese canonique de la verite UX du present pour la V1 executable.

Il ne remplace ni la vision UX, ni le playbook UX, ni la source de verite UI. Il fixe ce qui est vrai maintenant pour le produit reellement livre ou deja fige dans le repo vivant.

## Ce qui est vrai maintenant

La fiche du compte du dossier synthétique M4 présente la proposition durable et permet d’appliquer, de corriger ou de rejeter. Elle distingue le reçu historique de l’affectation actuelle. [Spec 052](../../specs/done/052-m4-mapping-assistant.md)

En [session partagée](../../specs/done/053-shared-m4-decision.md), seul le comptable voit la commande de mission si le serveur annonce cette capacité. Pour un dossier hors périmètre, la fiche revient à l’assistance existante. Après reconnexion Google, le comptable peut relire sa décision sans la confirmer à nouveau.

- La V1 reste orientee workbench de closing, pas SaaS generique.
- Le flux reel deja fige dans le repo est : `closing -> import -> mapping manuel + mapping assiste no-provider -> controls -> financial-summary -> financial-statements-structured -> workpapers -> document-storage-and-evidence-files -> exports-audit-ready -> minimal-annex`.
- Le present UX inclut maintenant un frontend borne sur `/` et `/closing-folders/:closingFolderId`, avec entree dossiers, detail dossier, import balance CSV borne, mapping manuel unitaire borne, cockpit controls/readiness read-only, dossier progress summary, preview `Financial summary` read-only, preview `Financial statements structured` read-only et bloc `Workpapers` avec maker update unitaire borne sur les items courants, upload document unitaire borne sur les current items avec workpaper persistant, download document unitaire explicite sur les documents deja visibles, frontiere dediee `WorkpapersPanel`, decision reviewer document unitaire sur les documents current eligibles deja visibles, decision reviewer workpaper humaine sur les anchors eligibles, audit-ready export pack UI et minimal annex preview read-only.
- Apres `030`, les increments frontend livres `032` a `035` durcissent la validation fail-closed des controls, la coherence des refreshs post-action, l'historique et le diff d'import, puis le refresh de l'annexe apres creation d'un export pack, sans nouveau runtime IA ni nouvelle promesse statutaire.
- Les specs `036` a `041` livrent et prouvent uniquement une demo locale integree sur donnees synthetiques, son cockpit, son polish data-heavy et ses smokes internes. Elles ne prouvent ni authentification SaaS durable, ni environnement interne partage, ni utilisateur externe, ni provider IA reel.
- La fondation M1.1 locale/synthetique A/B/C/D est livree ; D par la [PR #127](https://github.com/Qamrito-90/ritomer/pull/127), squash `3d1fad45cf930f446aba50d2e328958cfb1d812a` du 04.10.2026. [046](../../specs/done/046-authenticated-session-foundation-v1.md) est Done. [047](../../specs/done/047-shared-oidc-session-v1.md) est Done. La [PR #131](https://github.com/Qamrito-90/ritomer/pull/131) a livré le parcours de connexion Google qualifié en non-production. La preuve integree de candidate-05 du 03.10.2026 et les CI du 04.10.2026 restent distinctes, avec leurs reserves. M1 est terminé pour le parcours du comptable.
- Le candidat partage affiche « Se connecter avec Google » via un lien natif, sans choix d'acteur local ni chargement metier avant admission. Son bootstrap declare explicitement les capacites. Le bundle production refuse le bootstrap local et le fallback legacy ; une capacite partagee deja reconnue ne se degrade jamais vers le local. Le retour se limite au portefeuille ou a un dossier canonique, sans query/fragment. Erreur OIDC fixe sans detail fournisseur ; expiration, refus, CSRF et deconnexion reutilisent les etats explicites et la purge du coordinator existant. Les preuves synthétiques complètent la qualification Google de B39 en non-production.
- B seul ne modifiait aucune surface frontend. C apporte connexion, expiration/refus, reconnexion explicite et deconnexion, sans polling ni reconnexion automatique. La C2 finale D prouve le parcours local avec Vite, deux jars isolees et trois roles, cookie Secure sur loopback, expiration, reconnexion, logout, focus/multi-tab, clavier et viewport etroit. Cette couverture bornee ne vaut pas certification generale d'accessibilite. D corrige aussi le drainage borne du corps bootstrap 401 dans le coordinateur, sans nouvel ecran.
- Ce cadrage ne constitue aucune autorisation. Les etats de review, delivery, merge, decision owner et autorisation vivent uniquement dans les Evidence Packs, la pull request et les records specialises.
- La V1 reste bornee : les surfaces frontend 029 exposent des capacites existantes, mais ne transforment ni les previews financieres, ni l'audit-ready export pack, ni la minimal annex preview en livrables statutaires finaux.
- La V1 reste progressive et desktop-first. Les surfaces 029 et l’assistance de mapping 030 restent disponibles. Dans le parcours M4 livré, le comptable conserve la décision sur chaque proposition.
- La source de verite UI codable reste `docs/ui/ui-foundations-v1.md`.
- Le produit doit rester clair sous pression : contexte tenant, dossier, statut, blockers, next action et preuves doivent etre explicites.
- Les lectures sur `ARCHIVED` restent autorisees sur les surfaces closes qui le prevoient ; les writes restent bloques quand le workflow le demande.
- `controls-v1` est la premiere lecture de readiness du closing : pret, bloque, prochaine action.
- `financial-summary-v1` est une preview ultra-synthetique, non statutaire, non export final.
- `financial-statements-structured-v1` est une `STRUCTURED_PREVIEW`, non statutaire, disponible seulement en `PREVIEW_READY`.
- `workpapers-v1` apporte une couche de justification persistante anchor-driven avec maker/checker minimal.
- `document-storage-and-evidence-files-v1` ajoute de vraies pieces justificatives immutables, stockees en prive, visibles dans le cockpit et telechargees backend-only.
- `evidence-review-and-verification-v1` ajoute une verification reviewer par document, un resume derive par workpaper, et un gate evidence-aware avant `REVIEWED`.
- `exports-audit-ready-v1` ajoute un pack `ZIP` immutable, prive, idempotent et telecharge backend-only pour handoff audit-ready du closing.
- `029-pilot-closing-workflow-e2e-confidence-hardening-v1` livre les surfaces frontend durables de pilotage E2E : dossier progress summary, audit-ready export pack UI, minimal annex preview UI et reviewer workpaper decision UI.
- `minimal-annex-v1` est maintenant visible en frontend comme minimal annex preview non statutaire, read-only et preparee pour revue humaine ; elle ne devient pas une annexe legale finale.
- `030-ia-mapping-assiste-suggestion-review-v1` livre l'affichage et la revue humaine de suggestions de mapping IA no-provider, avec preuves visibles, `requiresHumanReview = true`, actions unitaires `ACCEPT`, `CORRECT`, `REJECT` via backend et mapping manuel comme autorite.

## Parcours M1 et suite de la trajectoire UX

- Le portefeuille est l’accueil de M1. Le comptable y reconnaît son entreprise et son rôle, ouvre un dossier autorisé, reprend un point de revue, revient au portefeuille et se déconnecte. La page Paramètres et la mémorisation du dernier dossier sont reportées. Voir le [bilan de M1](../product/v1-plan.md#bilan-de-m1).
- En developpement local, le kernel B et le coordinator C remplacent uniquement le passage par l'IdP externe. Ils ne contournent jamais les autorisations serveur et utilisent des utilisateurs synthetiques, memberships, roles et tenants existants ; l’environnement interne partagé de M1.2 utilise Google OIDC.
- La proposition d’assistance apparaît dans le panneau du compte sélectionné. Une saisie de justification en cours survit à l’ajout de pièces. Lorsque la base change, la personne compare les versions avant de confirmer.
- La carte livrée par 050 permet au comptable de suivre la mission sur le dossier synthétique. Après rechargement, il retrouve la proposition, sa version et son accord. Le compte reste libre. [Bilan de M3](../product/v1-plan.md#bilan-de-m3)
- Sur le dossier synthétique de M2, la carte affiche la provenance de la suggestion. Le comptable conserve la décision d’affectation. [Bilan de M2](../product/v1-plan.md#bilan-de-m2)
- Les signatures UX durables restent le workbench financier, la clarte sous pression, le contexte tenant/dossier et une IA verifiable, modifiable, rejetable et tracable.

## Ce qui est explicitement hors scope maintenant

Deja livre en frontend read-only ou controle :

- dossier progress summary
- workpaper reviewer decision UI
- audit-ready export pack UI
- minimal annex preview UI
- mapping suggestion review UI no-provider

Toujours hors scope maintenant :

- un frontend riche complet livre comme verite principale du produit
- une interface conversationnelle comme point d'entree primaire
- GraphQL
- une experience mobile profonde ou mobile-first
- un workflow compliance complet
- un acces auditeur externe complet
- un statutory filing ou un livrable CO final depuis les surfaces 029
- une annexe legale finale ou une presentation CO complete
- des comptes annuels statutaires finaux
- des exports finalises ou statutaires
- un PDF/ZIP final CO deliverable
- une approbation statutaire derivee d'une decision reviewer workpaper
- une IA active au centre de l'experience courante
- un appel modèle direct depuis le frontend ou un accès permanent au fournisseur
- les commentaires threades, la generation automatique et les signed URLs publiques pour les documents

## Decisions non negociables du present

- La clarte prime sur la sophistication.
- Les surfaces du present doivent refleter un workflow deterministe et explicite.
- Le contexte tenant et dossier doit rester visible sur les ecrans sensibles.
- Les statuts et niveaux de preparation doivent etre lisibles sans inferer un comportement cache.
- Les previews financieres ne doivent jamais etre presentees comme des etats statutaires ou des exports finaux.
- Les pieces justificatives sont evidence-first, audit-ready et rattachees a des anchors ou workpapers explicites.
- L'audit-ready export pack UI doit rester un handoff audit-ready soumis a revue humaine, pas un pack final pret au depot.
- La minimal annex preview doit rester non statutaire, read-only et explicitement preparee pour revue humaine.
- Les surfaces 029 proches d'une decision engageante doivent porter la posture `Prepared for human review` / `Human review required`.
- Les surfaces 030 de mapping assiste doivent porter la posture `AI mapping suggestion`, `Prepared for human review`, `Human review required`, `Read-only suggestion` et `Manual mapping remains the authority`.
- Quand une ambiguite de finalisation existe, le wording doit rester compatible avec `Not a final CO deliverable` et `Do not use as statutory filing`.
- La decision reviewer workpaper UI reste une decision humaine de workflow, pas une approbation statutaire.
- Les decisions `ACCEPT`, `CORRECT` et `REJECT` sur suggestion de mapping restent des decisions humaines unitaires via backend ; aucune UI ne doit introduire bulk auto-apply, auto-fill non confirme ou preselection silencieuse du mapping manuel.
- L'UX du present doit distinguer clairement courant, stale, historique et archive.
- Toute future UI doit rester coherente avec `docs/ui/ui-foundations-v1.md` et avec les contrats reels exposes par le backend.

## Artefacts vivants detailles du repo

- `docs/ui/ui-foundations-v1.md`
- `docs/product/product-roadmap.md`
- `docs/product/v1-plan.md`
- `specs/done/014-frontend-controls-readiness-cockpit-v1.md`
- `specs/done/015-frontend-closing-folders-entrypoint-v1.md`
- `specs/done/016-frontend-import-balance-v1.md`
- `specs/done/017-frontend-manual-mapping-v1.md`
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
- `specs/done/006-controls-v1.md`
- `specs/done/007-financial-summary-v1.md`
- `specs/done/009-financial-statements-structured-v1.md`
- `specs/done/010-workpapers-v1.md`
- `specs/done/011-document-storage-and-evidence-files-v1.md`
- `specs/done/012-evidence-review-and-verification-v1.md`
- `specs/done/013-exports-audit-ready-v1.md`
- `contracts/openapi/controls-api.yaml`
- `contracts/openapi/financial-summary-api.yaml`
- `contracts/openapi/financial-statements-structured-api.yaml`
- `contracts/openapi/workpapers-api.yaml`
- `contracts/openapi/documents-api.yaml`
- `contracts/openapi/exports-api.yaml`
- `contracts/openapi/mapping-suggestions-api.yaml`

## Regle de maintenance

Mettre a jour ce document seulement si la verite UX du present change reellement, par exemple :

- nouveau jalon de workflow visible par l'utilisateur
- changement durable de statut, de readiness ou de semantique de revue
- nouvelle surface evidence-first qui devient partie du present
- sortie d'un hors-scope devenu reellement actif

Ne pas y recopier les specs ni la prose des Word.

## References Word sources utilisees

- `docs/reference-word/1.4-UX-Cadrage-V1.docx`

Le Word `1.4` est un snapshot de cadrage. Ses hors-scope historiques sur `controls`, `financial-summary`, `financial-statements-structured`, `workpapers`, `document-storage-and-evidence-files`, `evidence-review-and-verification` et `exports-audit-ready` ne sont plus valides dans le present du repo vivant.

Apres `030`, les formulations qui placent strictement hors scope les surfaces frontend d'audit-ready export pack, de minimal annex preview, de decision reviewer workpaper ou de revue humaine des suggestions de mapping no-provider ne sont plus valides pour le present du repo vivant.

## Note de precedence

En cas d'ecart, le markdown canonique du repo prime sur le Word de reference.


## Capacités du dossier en configuration locale

Le dossier présente Import, Mapping, Bouclement, Justifications, États, Revue et Export, avec une Synthèse de dossier. Les services du profil authentifié indiquent les capacités disponibles. La navigation vers un compte, une justification ou un pack conserve le contexte de son dossier. Les vues financières affichent la version et la devise disponibles. Une absence de source a un libellé distinct de zéro.

Les capacités locales de closing ajoutent le journal d’ajustements, les exercices liés, la revue globale, les originaux documentaires versionnés et l’activité. Le référentiel, les rôles et les données déterminent quelles actions sont proposées. Le [bilan de clôture de la spec 051](../../specs/done/051-closing-workspace.md#bilan-de-clôture) précise les parcours qualifiés sur données synthétiques et les limites de la recette. La disponibilité déployée dépend de la version livrée et de sa configuration.
