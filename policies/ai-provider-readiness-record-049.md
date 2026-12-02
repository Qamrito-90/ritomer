# M2-049 — Préparation d’un essai OpenAI

```text
OWNER_DECISION_RECORD
DECISION_ID=M2-049-LOCAL-20261129
DECISION=APPROVE_WITH_CONDITIONS
DECIDED_BY=Luis Allauca
DECISION_DATE_UTC=2026-11-29T11:16:58Z
AUTHORIZED_ACTION=Implémenter et vérifier le lot local « Un clic, un appel OpenAI, zéro relance » et archiver 048.
AUTHORIZED_SCOPE=Les 23 chemins du mandat 049, preuves hors Git sous out/m2-049-local/.
BOUND_OBJECT=Plan M2-049 et mandat local sur 8ed51b73953d1a779f6e4de7679e356fa1abe6d1.
CONDITIONS=Revue distincte du diff exact, SDK et navigateur éprouvés sur simulateur, 48 heures au total jusqu'au 2026-12-01T11:16:58Z, 0 CHF.
ACCEPTED_RESIDUAL_RISKS=Qualification locale synthétique uniquement.
EXPLICITLY_NOT_AUTHORIZED=Appel OpenAI, clé réelle, livraison GitHub, déploiement ou exécution externe.

AUTHORIZATION_RECORD
TYPE=IMPLEMENTATION_AUTHORIZED
STATUS=YES
RECORD_ID=M2-049-LOCAL-20261129
BOUND_OBJECT=8ed51b73953d1a779f6e4de7679e356fa1abe6d1, plan et mandat M2-049 du 29 novembre.
BOUND_SCOPE=Fermeture de 048 et ouverture de 049, transport et reçu, POST, carte et tests dans les 23 chemins du mandat.
CONDITIONS=Simulation locale exclusivement, revue comprise, échéance 2026-12-01T11:16:58Z.

AUTHORIZATION_RECORD
TYPE=SENSITIVE_EXECUTION_AUTHORIZED
STATUS=NO
RECORD_ID=M2-049-LOCAL-20261129
BOUND_OBJECT=Futur appel du serveur Ritomer vers OpenAI pour 049.
BOUND_SCOPE=Aucune exécution fournisseur.
CONDITIONS=Une décision distincte devra identifier le SHA-256 de l'artefact, l'environnement, la commande et le plafond.
```

## Variante Global — 30 novembre 2026

Les captures de Luis établissent la configuration Global de `ritomer-dev`. La préparation locale vise la destination Standard `https://api.openai.com/v1/chat/completions` pour `OPENAI_GLOBAL`. Les observations Europe du 29 novembre restent historiques. Le traitement, la conservation, le partage et les droits du backend en Global restent à établir ou accepter avant tout clic réel.

La [fiche officielle du snapshot](https://developers.openai.com/api/docs/models/gpt-5.4-mini.md) fixe 272 000 jetons d’entrée maximum pour `gpt-5.4-mini-2026-03-17`. Le [tarif Standard](https://developers.openai.com/api/docs/pricing.md) donne (272 000 × 0,75 + 256 × 4,50) / 1 000 000 = **0,205152 USD** de crédits API, en comptant toute l’entrée au tarif sans cache. Le SDK demande une génération sans outil. Le budget Global approuvé pour un futur clic est de 0,21 USD de crédits API. Le reçu conserve la borne et l’usage déclaré en jetons. L’estimation est en USD et reste inconnue en l’absence d’usage cohérent ou de tarif vérifié.

Luis a autorisé la préparation locale USD sur le diff Global `5411dad0d644408894afc63e963ad00f2271517899a7057f7031da2afa2b4cd3` issu du squash `aee5083fe79589aa071faa026177940d23af9a52`. `IMPLEMENTATION_AUTHORIZED=YES` pour le contrôle du budget, le reçu, leurs tests et documents dans les 16 chemins du correctif Global. Budget de cette préparation sur transport intercepté : 0 USD et zéro appel fournisseur. L’autorisation sensible de l’ancien JAR (`1d1b30bbedeba2eaad8ce21bf4509ae7e9bc434aa069a02c5025750ba7de68a5`) est invalidée pour le nouvel artefact. `SENSITIVE_EXECUTION_AUTHORIZED=NO` sur ce dernier jusqu’à décision distincte sur son empreinte, l’environnement, la commande et l’unique clic.

## État du projet fournisseur au 29 novembre 2026

Le snapshot `gpt-5.4-mini-2026-03-17` a été vu historiquement dans `ritomer-dev`. Le canary historique sur le domaine global a donné HTTP 400 `invalid_request_error`, sans retour modèle ni usage. La cause précise reste indéterminée. Pour le nouvel essai, la seule destination prévue est `https://eu.api.openai.com/v1/chat/completions`. Aucun essai, même de connectivité, n’est autorisé ici. [État historique du projet](ai-provider-readiness-record-042a.md)

Avant décision, obtenir pour ce projet l’accès effectif du seul backend au modèle sur l’hôte EU, une clé limitée et temporaire injectée au processus, les régions de traitement et stockage y compris secours, le régime MAM/ZDR, l’effet de store=false, les durées et accès aux contenus, traces, journaux et support, le non-entraînement et les conditions contractuelles applicables. Les anciens écrans signalaient une journalisation par appel activée et l’audit désactivé. Ces observations et les crédits historiques demandent confirmation. Ne transmettre, archiver ou imprimer aucune clé, cookie, en-tête d’authentification, donnée client, requête ou réponse brute.

## Coût historique de la variante Europe

Le tarif public Standard indicatif de GPT-5.4 mini est de 0,75 USD par million de jetons entrants sans cache et 4,50 en sortie. La majoration régionale de 10 % donne 0,825 et 4,95 USD. Cours BCE du 27 novembre 2026 : 1 EUR = 1,0957 USD et 0,9157 CHF, soit environ 0,83572146 CHF/USD. Consultation de sources publiques indexées le 29 novembre, sans accès au projet. [Modèle et tarification publique](https://developers.openai.com/api/docs/models/gpt-5.4-mini) · [Cours BCE](https://www.ecb.europa.eu/stats/exchange/eurofxref/shared/pdf/2026/11/20261127.pdf)

Hypothèse à faire confirmer pour la requête complète figée, messages, catalogue, schéma, enveloppe et éventuel habillage fournisseur inclus : au plus 8 192 jetons d’entrée et 256 de sortie. La borne correspond à (8 192 × 0,825 + 256 × 4,95) / 1 000 000 = **0,0080256 USD**, soit **0,006708 CHF** arrondis vers le haut au cours de référence. Le simulateur peut utiliser des devises fictives dans son autorisation et distingue estimation et dépense fournisseur, toujours nulle dans 049.

La requête complète observée sur la boucle locale fait 3 657 octets, empreinte SHA-256 `a5c51153a5d22e4d40e16e4809cc25b0979fbd7ca366531f68dc18cc87f1be9a`. Si seule la fenêtre publique du modèle (400 000 jetons) peut être justifiée, la borne prudente avec la sortie demandée de 256 atteint 0,3312672 USD, soit **0,276848 CHF** au même cours. Elle dépasse le plafond proposé. Un futur changement des octets rend le chiffrage par empreinte inapplicable.

Le serveur compare le SHA-256 du corps complet sérialisé au corps autorisé pour le mode EU, contrôle aussi sa taille et réserve le coût maximal avant émission. Le contrôle sur les octets ne certifie pas la tokenisation interne du fournisseur. Confirmer le plafond facturable d’entrée pour ces octets, le tarif régional réellement applicable au projet, le change majorant, les frais et la durée de validité avant de fournir une autorisation. Faute de ces preuves le coût garanti du futur appel reste indéterminé et l’essai reste désarmé. Le plafond de 0,10 CHF est proposé à Luis. Si l’usage manque, le reçu indique UNKNOWN, y compris après timeout.

## Nouvelle surface Jackson

La revue 048 a identifié 16 avis sur jackson-core et jackson-databind 2.19.4 déjà présents. Pour la source distante prévue, OkHttp arrête les réponses non-200 avant le gestionnaire d’erreurs du SDK, rejette les encodages résiduels et borne le flux décompressé à 16 384 octets avant Jackson. La lecture brute du SDK puis le parcours synchrone de l’arbre JSON limitent profondeur, nombres, doublons et contenu résiduel. Seuls les champs explicites, compteurs entiers bornés et sorties v2 validées sont utilisés. Aucun binding polymorphe, DataInput, conversion en objets métier arbitraires ou journalisation du corps. Les tests emploient notamment des JSON ordinaires comprimés, en dessous et au-dessus de la limite. Cette analyse porte sur ce point d’entrée. La revue et le tarif devront rester valables pour la future exécution. [Revue initiale du SDK](dependency-security-review-m2.md)
