# UI Foundations V1
Source of truth UI produit - SaaS suisse de clôture comptable IA-native

Version 1.0  
Statut : **authoritative for frontend foundations**  
Périmètre : **web app principale + déclinaisons mobiles adaptées + écrans data-heavy du closing + interactions IA soumises à validation humaine**

## 1. Mandat

Ce document traduit la vision UX, la vision d'architecture et la vision IA-native en règles **codables** pour le frontend.  
Il ne remplace pas Figma, Storybook ni les ADRs : il les alimente et les précède.

Il est **autoritaire** sur 4 sujets :
1. les tokens design et leurs usages ;
2. les conventions visuelles du financial workbench ;
3. les patterns IA evidence-first et audit-ready ;
4. les garde-fous de delivery UI.

## Espace dossier et navigation du closing

La Synthèse ouvre le dossier et regroupe ses blocages et sa prochaine action. Les sept étapes suivent l’ordre Import, Mapping, Bouclement, Justifications, États, Revue et Export. La sélection reste indépendante du statut métier. Sur écran étroit, le ruban défile horizontalement et le compte choisi occupe la largeur disponible. Échap ferme le détail et remet le focus sur le compte d’origine.

Dans Mapping, les affectations individuelles et collectives portent sur les comptes sélectionnés. L’aperçu collectif indique les anciennes cibles et la cible commune. L’assistance conserve les actions et preuves du service actif. Un accord dans une mission est distinct d’une affectation enregistrée. Les montants des comptes en revue proviennent de la balance importée.

## 2. North star

- Premium mais sobre
- Clair sous pression
- Confiance et auditabilité visibles

## 3. Principes produit non négociables

- **Less is more** : chaque écran montre l'essentiel pour la tâche en cours.
- **Confiance visible** : contexte client/dossier visible, états clairs, preuves accessibles, actions tracées, séparation stricte des tenants.
- **Vitesse sans panique** : hors actions irréversibles, préférer **Undo** à la multiplication des confirmations.
- **Cohérence multi-plateforme sans clonage** : mêmes concepts, termes et icônes ; mise en page adaptative.
- **Workbench financier, pas SaaS générique** : tableaux, preuves, formats financiers et statuts métier sont de premier rang.
- **IA au service de l'expert** : chaque suggestion IA doit être vérifiable, modifiable, rejetable et traçable.

### Lois de design system

- Jamais de raw hex dans le code applicatif.
- Jamais d'information critique codée par la couleur seule.
- Jamais d'icon button sans libellé accessible.
- Jamais de contenu critique caché derrière un hover-only pattern.
- Toujours afficher le contexte tenant / dossier sur les écrans sensibles.
- Toute action IA modifiant un livrable officiel passe par une revue humaine.

## 4. Stack front retenue

- **Tailwind CSS**
- **shadcn/ui**
- **Radix Primitives**
- **CSS variables** comme source de vérité du theming
- **TanStack Table** pour les grilles métier
- **React Hook Form + Zod** pour les formulaires

### Garde-fous

- Les composants système vivent dans `frontend/src/components/ui/*`
- Les composants métier workbench vivent dans `frontend/src/components/workbench/*`
- Les tokens sémantiques vivent dans `frontend/src/styles/tokens.css`
- Les helpers de format vivent dans `frontend/src/lib/format/*`
- Les écrans ne consomment jamais de couleur brute
- Les écrans n'inventent pas leurs propres variants

## 5. Système visuel

### Répartition d'expression

- **70% trust / navy / neutres**
- **20% indigo d'interaction**
- **10% accents sémantiques**

### Tokens sémantiques essentiels

#### Surfaces
- `surface.canvas`
- `surface.default`
- `surface.sunken`
- `surface.elevated`
- `surface.overlay`

#### Texte
- `text.default`
- `text.muted`
- `text.soft`
- `text.inverse`
- `text.link`

#### Bordures
- `border.default`
- `border.strong`
- `border.focus`
- `border.critical`

#### États
- `state.selected`
- `state.disabled`
- `state.loading`

#### Familles sémantiques
- `primary.*`
- `success.*`
- `warning.*`
- `error.*`
- `info.*`

#### Workflow
- `workflow.draft`
- `workflow.review`
- `workflow.validated`
- `workflow.finalized`
- `workflow.exported`

### Mapping Tailwind

Utiliser exclusivement les conventions sémantiques de type :
- `bg-background`
- `text-foreground`
- `border-border`

Interdits :
- `bg-[#xxxxxx]`
- `text-[#xxxxxx]`
- variants visuels improvisés au niveau écran

## 6. Typographie, formats et mouvement

### Typographie
- Font UI : **Inter** si disponible, sinon `ui-sans-serif`
- Tous les montants, pourcentages, colonnes chiffrées et dates en **tabular-nums**

### Hiérarchie
- Display : 32 px
- H1 : 24 px
- H2 : 20 px
- H3 : 18 px
- Body : 14 px
- Meta : 12 px

### Formats
- Monnaie : `CHF 12 345.67`
- Négatif : `-12 345.67`
- Pourcentage : `12.4 %`
- Date : `31.12.2025`
- Période : `FY25` / `Q4 2025`

### Layout
- Base spacing : 4 px
- Échelle : 4 / 8 / 12 / 16 / 24 / 32 / 48
- Radius : 8 / 12 / 16 / 24
- Ombres : discrètes
- Motion : 120 / 180 / 240 ms
- Respect strict de `prefers-reduced-motion`

## 7. Charts et visualisation de données

Les graphiques restent secondaires par rapport au tableau de preuve, mais leur sémantique est fixe.

- **Actual** : série de référence principale
- **Forecast / projection** : visuellement distinct de Actual
- **Période précédente** : comparaison historique
- **Anomaly / exception** : toujours couplée à icône ou badge
- **Critical risk** : jamais la couleur seule
- **Validated / OK** : peut être renforcé par coche ou marqueur
- **Confidence band** : surface légère, sans texte dedans

## 8. Règles du financial workbench

- Sidebar desktop : **5 à 7 entrées max**
- Header global + breadcrumb + contexte client/dossier toujours visible
- Mobile : adaptation intelligente, pas clone du desktop
- Densité : `comfortable` / `default` / `compact`
- Tables : header sticky, première colonne gelable, filtre visible, row actions, bulk actions, états empty/loading/error
- Seules les actions irréversibles ou officielles demandent confirmation
- Le reste doit privilégier **Undo**
- Maker / checker visible sans ouvrir plusieurs écrans
- L'audit visible doit exister dans l'interface, pas seulement en base

### Dictionnaire des statuts workflow

- **Brouillon**
- **Importé**
- **Mappage en cours**
- **Mappé**
- **EF générés**
- **À justifier**
- **À revoir**
- **En attente de validation**
- **Validé**
- **Retourné**
- **Prêt à finaliser**
- **Finalisé**
- **Exporté**

### Wording durable des surfaces 029

Les surfaces `029` doivent employer un vocabulaire de revue humaine et de preview operationnelle. Elles ne doivent jamais laisser croire a une finalisation CO, a un depot statutaire ou a une approbation automatique.

Termes canoniques autorises :

- **Audit-ready export pack**
- **Minimal annex preview**
- **Preview non statutaire**
- **Non statutory**
- **Prepared for human review**
- **Human review required**
- **Not a final CO deliverable**
- **Do not use as statutory filing**

Usage attendu :

- `Audit-ready export pack` designe un pack de handoff et de revue, pas un livrable final.
- `Minimal annex preview` designe une preview read-only, non statutaire et preparee pour revue humaine.
- `Prepared for human review` et `Human review required` doivent accompagner les surfaces proches d'une decision engageante.
- `Not a final CO deliverable` et `Do not use as statutory filing` doivent etre utilises quand une ambiguite de finalisation pourrait exister.

Termes explicitement interdits dans l'UX produit :

- **CO-ready**
- **statutory-ready**
- **official financial statements**
- **annexe officielle**
- **annexe CO finale**
- **final CO annex**
- **final accounts approved**
- **automatically approved**
- **AI-approved**
- **ready to file**
- **certified**
- **signature** quand le terme implique une finalisation officielle

## 9. Contrats d'interaction IA-native

Toute interaction IA doit être :
- evidence-first
- explicable
- tracée
- revueable
- compatible human-in-the-loop

### Composants signature IA

#### AI Suggestion Card
Contient :
- titre
- statut
- proposition
- rational court
- niveau de confiance
- preuves
- actions accepter / modifier / rejeter

Sur la carte locale M3, « Suivre la mission » ouvre les étapes, la consommation, l’échéance de démonstration, la proposition versionnée et l’auteur de la décision. L’action « Enregistrer mon accord sans affecter le compte » clôt la revue. Au rechargement, le suivi relit le serveur. Une issue inconnue reste visible et le tableau conserve le classement manuel.

En mode d’affectation sur le dossier M4, l’assistance suit le compte sélectionné. La carte expose les preuves et la version avant les trois décisions humaines. Le reçu conserve l’action exacte et les rubriques concernées. L’affectation actuelle provient du mapping manuel relu. Une réponse de décision manquante déclenche une relecture et un retour explicite si la décision demeure incertaine. [Spec 052](../../specs/active/052-m4-mapping-assistant.md)

#### Evidence Block
Contient :
- source
- extrait
- période
- lien "voir plus"

#### Source Drawer
Contient :
- liste de sources
- métadonnées
- fragments
- navigation vers la pièce

#### Audit Timeline
Contient :
- qui
- quoi
- quand
- preuve
- statut

#### Review Panel
Contient :
- checklist
- commentaires reviewer
- décision maker/checker

#### File Evidence Card
Contient :
- nom de pièce
- type
- date
- source
- statut de vérification

### Safe failure obligatoire

- Si l'IA ne sait pas, elle le dit.
- Si la preuve est insuffisante, elle demande une clarification.
- Si la sortie est sensible, elle se met en attente de validation.
- Si une source est indisponible, l'interface le signale au lieu d'inventer.

## 10. Catalogue de composants V1

### Shell et navigation
- App Shell
- Command Palette
- Tabs
- Drawer / Side Panel

Derogation 004 AppShell : dans `004`, AppShell conserve `header`, `sidebar`, `breadcrumb`, `sticky action zone` et contexte tenant visible en lecture seule ; aucun tenant switch interactif n'est autorise.

### Session et contexte protégé — contrat M1.1C

Ce contrat accompagne le coordinator frontend C livré dans [046](../../specs/done/046-authenticated-session-foundation-v1.md). D raccorde ce parcours au kernel existant et corrige le drainage du corps bootstrap `401` après expiration immédiate de la session prête : sans parsing ni accumulation, sans bloquer la reconnexion, sous 64 KiB/cinq secondes et annulation au changement de génération ou dispose. Aucun écran ni fonctionnalité supplémentaire n'est ajouté. Ce raccordement est livré par la [PR #127](https://github.com/Qamrito-90/ritomer/pull/127), squash `3d1fad45cf930f446aba50d2e328958cfb1d812a` du 04.10.2026. Sa validation locale sur données synthétiques reste liée à candidate-05 du 03.10.2026 ; elle ne crée aucune autorisation de relance.

- Un coordinateur unique pilote initialisation, connexion, contexte utilisateur/tenant/dossier, expiration, refus et déconnexion. Le router l'installe avant le contenu protégé ; aucun appel métier ne précède la résolution du contexte et aucun bootstrap ne part au simple import.
- Le parcours local utilise bootstrap → connexion explicite → rebootstrap → `/api/me`. Le choix affiche seulement les libellés fournis ; aucun UUID acteur, subject ou actorKey n'apparaît dans le DOM ou l'URL, même dans des détails fermés. Aucun identifiant technique ne sert de libellé utilisateur de secours. Le retrait du créateur technique d'un pack ne change ni le DTO ni l'audit.
- Les états chargement, connexion requise, expiration, accès refusé, contexte indisponible, panne réseau, timeout, erreur serveur et réponse invalide sont explicites. Un `401` après disponibilité ou une révocation globale efface le contexte utilisateur/tenant/dossier et le CSRF et démonte le contenu protégé. Les réponses tardives ne restaurent aucun contexte abandonné.
- Un `403 ACCESS_DENIED` reste un refus contextualisé, sans reconnexion ou répétition automatique ; un `404` métier reste opaque. Un rejet CSRF suspend les mutations pendant une reprise contrôlée, sans jamais rejouer automatiquement l'action métier.
- En développement local seulement, le `404` du bootstrap initial permet `LEGACY_PROXY_TRANSITION` puis le parcours existant via `/api/me`, sans ajout de bearer ou de CSRF. Le bundle production et tout coordinator ayant reconnu le partagé refusent cette transition et un bootstrap local. Une panne ou une perte de capability ultérieure ne déclenche aucun fallback. Une capacité absente ne promet aucun login/logout serveur disponible.
- Les requêtes utilisent des credentials same-origin. Le CSRF courant reste en mémoire ; une mutation métier `SESSION_READY` sans token est bloquée avant le réseau. Aucun secret, bearer, cookie ou SID n'est exposé dans DOM, URL, storage, IndexedDB ou channel. Les endpoints session n'emploient pas de header tenant ; le backend reste l'autorité pour les droits métier.
- La déconnexion est explicite, accessible au clavier, avec focus visible et prévention du double clic. Le contexte local disparaît immédiatement ; seule la confirmation serveur autorise l'affichage d'une fermeture réussie, suivie d'un bootstrap anonyme. Une panne réseau affiche « Déconnexion non confirmée » et ne réouvre pas silencieusement le contexte sur focus ou message inter-onglets.
- L’accueil authentifié est le portefeuille des dossiers autorisés. « Ouvrir » mène au dossier et « Retour dossiers » ramène au portefeuille. La page Paramètres et la mémorisation du dernier dossier sont reportées.
- Le retour après connexion reste en mémoire : `/` ou `/closing-folders/{UUID canonique lowercase}` uniquement. Query, fragment, schéma, doubles slashs, backslashes, contrôles et encodages non autorisés sont refusés avec retour à `/`. Un chemin accepté ne confère aucun accès au dossier.
- Initialisation, revalidation, focus et visibility sont dédupliqués, sans polling. Le channel `ritomer:session:v1` transmet seulement `{type: "SESSION_CHANGED"}`, sans identité, secret ni écho. Si `BroadcastChannel` est indisponible, conserver focus/visibility sans fallback storage et nettoyer les abonnements.
- Les téléchargements de documents et de packs contrôlent la génération avant réception exploitable des en-têtes, après lecture du Blob, avant résultat API, puis dans le panneau après `await` et immédiatement avant création de l'URL objet, sans attente intermédiaire. Une réponse périmée ne notifie pas une nouvelle expiration et ne déclenche ni succès, ni URL objet, ni lien, ni clic. Seul le verrou de sa tentative est libéré. Le délai unique de 5 000 ms couvre en-têtes et corps ; timeout et invalidation terminent aussi une attente simulée ignorant l'abort.

Les libellés, contrôles et états utilisent les composants du design system et une disposition adaptée au viewport étroit. Les tests C du frontend simulé couvrent leur structure, navigation clavier et accessibilité automatisée ; ils restent distincts de la C2 intégrée D du 03.10.2026. Celle-ci a prouvé sur candidate-05 les scénarios cookie, proxy, jars isolées et navigateur : connexion/dossier/action autorisée, refus/expiration, reconnexion explicite, déconnexion, focus/multi-tab, safe return, clavier, viewport étroit et privacy. Cette couverture locale et bornée ne certifie pas une accessibilité ou une absence de fuite universelles. La spec 046 est terminée pour la fondation locale M1.1.

### Connexion partagée — M1.2 / 047

Le bootstrap partagé déclare `localLoginAvailable=false` et `oidcLoginAvailable=true`, sans catalogue d'acteurs. L'entrée anonyme affiche un lien natif « Se connecter avec Google » vers l'initiation same-origin ; aucun fetch de login, sélection d'email ou token dans le lien. Le retour est limité aux chemins internes déjà admis. Le callback réouvre le shell puis le bootstrap et `/api/me` établissent le contexte avant tout chargement métier.

Un refus OIDC affiche « La connexion a été refusée. Réessayez. » sans reproduire de paramètre fournisseur. Logout, expiration, accès révoqué et réponse tardive conservent la purge, les retours de focus et l'absence de rejeu automatique du contrat précédent. Le choix local reste réservé au développement local. Le socle de [047](../../specs/done/047-shared-oidc-session-v1.md) est livré par PR #130 ; la campagne Cloud B39 du 26.11.2026 a vérifié les trois parcours Google et l’état du Workbench pour chaque tenant. Aucun changement UX durable supplémentaire.

### Actions et feedback
- Button / Icon Button
- Toast + Undo
- Dialog / AlertDialog

### Saisie
- Input / Textarea
- Select / Combobox
- Date / Period Picker

### Data-heavy
- Data Table
- Filter Bar
- Empty / Error / Skeleton State
- Badge de workflow

### Gates minimales d'acceptation

Chaque composant doit documenter et implémenter :
- `default`
- `hover`
- `focus`
- `disabled`
- `loading`
- `error`

Et prouver :
- navigation clavier
- focus visible
- contrastes
- comportement mobile / desktop
- état empty / loading / error
- confirm vs undo explicite
- analytics si parcours clé
- audit event si action sensible ou IA
- source handling si composant IA

## 11. Gouvernance de delivery

### Definition of Done UI

Aucun composant ne passe en production sans :
- états minimaux documentés et implémentés
- accessibilité vérifiée
- comportement responsive explicite
- token mapping explicite
- story + test + référence token avant merge

Exception explicite `004` :
- Storybook etait `OUT` pour `specs/done/004-frontend-foundation-design-system.md`
- la preuve remplacante obligatoire est : route `/` de demonstration interne + tests `Vitest + React Testing Library + axe-core` + mapping token explicite
- aucun package `@storybook/*` ni dossier `.storybook/` n'est autorise dans `004`

### Règle de gouvernance

Toute nouvelle décision structurante frontend crée ou modifie un ADR dans `docs/adr/`.

## 12. Convention repo à appliquer

### Documentation
- `docs/ui/ui-foundations-v1.md` -> source de vérité UI
- `docs/adr/0005-front-ui-stack-and-design-system.md` -> décision structurante
- `specs/done/004-frontend-foundation-design-system.md` -> verite normative de `004`

### Frontend
- `frontend/src/styles/tokens.css`
- `frontend/src/components/ui/*`
- `frontend/src/components/workbench/*`
- `frontend/src/lib/format/*`

## 13. Ce que ce document ne fait pas

Ce document :
- ne remplace pas Figma
- ne remplace pas Storybook
- ne remplace pas les specs d'implémentation
- ne doit pas être utilisé pour élargir le périmètre d'un sprint backend

## 14. Règle d'intégration projet

- **À intégrer immédiatement dans le repo comme source de vérité documentaire**
- **À utiliser dès maintenant comme contrainte de langage produit**
- **Le socle borne de `004` a ete implemente via `specs/done/004-frontend-foundation-design-system.md` comme tranche d'enablement frontend differee**


## Espace de dossier 051

La fiche de compte, les tableaux financiers et la bibliothèque de pièces conservent l’objet sélectionné lorsque l’utilisateur consulte une source associée. Les vues organisent les états de préparation, d’affectation, de revue humaine et de vérification des pièces dans des colonnes ou des libellés distincts. Le niveau de détail s’adapte à la largeur disponible. Une source monétaire indisponible reste explicite.

Une lecture asynchrone précise son chargement, son échec ou sa confirmation. La sauvegarde automatique porte sur les préférences et les brouillons pour lesquels le serveur peut garantir la base courante. Les validations comptables et les changements collectifs ont leurs propres commandes et retours.
