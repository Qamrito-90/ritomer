# M1.2 — Qualification de l'environnement partagé

## État courant

Pour V29, voir [les acquis M5.1](#m51-en-non-production) et [la qualification 054](#qualification-054). Les résultats de B39 ci-dessous concernent le socle M1.2.

Le 26 novembre 2026, la campagne B39 a satisfait le contrat `BROWSER_UI` dans l’environnement partagé de non-production. Ritomer a admis A, B puis A reconnecté avec Google. Les deux lectures de collecte à 60 secondes d’intervalle ont corrélé les mêmes 37 opérations. Pour A et B, le profil, la pièce et l’export ont chacun été servis par deux instances d’une même révision. Les quatre lectures hors tenant ont reçu HTTP 404.

Après révocation, A a reçu HTTP 403. Après restauration, le navigateur de A a reçu HTTP 401 jusqu’à sa reconnexion. La déconnexion normale a renvoyé HTTP 204 puis le profil de A a renvoyé HTTP 401. B a conservé ses trois accès. Le rail PostgreSQL local à deux JVM couvre le refus du cookie exact et de l’ancien CSRF. Le rejeu exact inter-instance après déconnexion reste non mesuré sur Cloud.

Le repos applicatif, le retrait des accès temporaires et la fermeture du navigateur ont été vérifiés. À 20 h 10 Zurich, Run était en mode manuel à zéro et SQL en `NEVER`. Les dix Jobs de B39 étaient terminés, pour 197 exécutions recensées. Les coûts de conservation persistent. Les reçus détaillés et les comptes de qualification sont conservés hors Git.
Le socle de la spécification [047](../specs/done/047-shared-oidc-session-v1.md)
a été livré par la PR #130 (`2188dd553f13ac8fda9019ebe391c2ec3bde171b`). La [PR #131](https://github.com/Qamrito-90/ritomer/pull/131) a intégré le complément qualifié dans `main` le 27 novembre.

Ce guide décrit le parcours actuel. Il ne renouvelle aucun mandat, budget,
créneau, droit ou autorisation consommée. Les paramètres de campagne restent
dans la configuration et les records applicables ; aucune date passée ne sert
de commande de reprise.

## Acquis à réutiliser

- FIX74 : Chromium et Spring HTTPS réels, 14 réponses corrélées à 14 événements
  serveur ; ancienne session refusée après révocation, restauration et reconnexion ;
  ancien CSRF refusé avant logout valide ; session déconnectée refusée ; B préservé.
- Le cas d'interruption après révocation ferme la famille de processus détenue,
  retire les bindings de la fixture et ne publie aucun export de réussite.
- Playwright 1.63.0, Chromium Headless Shell révision 1243, version 153.0.8010.12
  réellement vérifiés. Chromium 1200 ne constitue pas cette preuve.
- Le rail PostgreSQL à deux JVM conserve sa preuve distincte FIX72. Il n'a pas été
  relancé par FIX74 ; les résultats antérieurs gardent leur portée et leur date.

FIX74 utilisait un filtre de rétention du cookie. Le parcours actuel laisse
Spring émettre normalement ses expirations. Sur loopback, le client A conserve
uniquement sa propre session applicative, en mémoire, depuis le callback synthétique.
Le servlet observe l'identité de la session reçue sans modifier la réponse.
Les 30 requêtes comprennent 14 contrôles de session et 16 téléchargements via
les contrôleurs produit, avec un contenu distinct par tenant. Le client compare
la taille enregistrée, l'en-tête Content-Length, la longueur reçue et le SHA-256.
Le stockage de test est temporaire et local. Un seul servlet émet les événements.
Le résultat attendu du contrôle P7 à deux instances est `TWO_INSTANCES_NOT_PROVEN`.

## Reproduire le parcours local si une modification le nécessite

Depuis la racine du dépôt Windows, utiliser le Python local, le frontend construit
correspondant aux sources et le Chromium du lockfile. Le test compare la version
réellement lancée aux métadonnées Playwright. Aucun login Google n'est nécessaire.
Avec `RITOMER_M12_BROWSER_TEST=true`, les deux cas ci-dessous exercent une
session et une interruption à partir des sources du dépôt. Leurs résultats
Windows sont conservés séparément des rapports de la suite portable.

```powershell
$env:RITOMER_M12_FIXTURE_PYTHON = (Get-Command python.exe -ErrorAction Stop).Source
$env:RITOMER_M12_BROWSER_TEST = 'true'
$env:RITOMER_M12_RUN_ID = [guid]::NewGuid().ToString()
$env:RITOMER_M12_CHROMIUM = (Resolve-Path "$env:LOCALAPPDATA\ms-playwright\chromium_headless_shell-1243\chrome-headless-shell-win64\chrome-headless-shell.exe").Path
$env:RITOMER_M12_BROWSER_RESULT = (New-Item -ItemType Directory -Path ("out/recette-locale-" + [guid]::NewGuid())).FullName
# Les assets frontend/dist doivent correspondre au frontend courant.
Push-Location backend
try {
  .\gradlew.bat --offline --no-daemon test --rerun `
    --tests '*SharedOidcBrowserTest.browser-owned sessions*' `
    --tests '*SharedOidcBrowserTest.interruption after revocation*'
  if ($LASTEXITCODE) { throw 'Parcours local incomplet' }
}
finally { Pop-Location }
$env:RITOMER_M12_LOCAL_OBSERVATIONS = Join-Path $env:RITOMER_M12_BROWSER_RESULT 'local-browser-observations.json'
& $env:RITOMER_M12_FIXTURE_PYTHON -B backend/scripts/m12_qualification/test_browser_evidence.py -v
if ($LASTEXITCODE) { throw 'Reçus locaux refusés' }
```

Vérifier les codes de sortie et résultats réels des deux commandes, les scénarios
nominal et interrompu, les 30 corrélations et la cessation de la fixture.
Conserver l'identifiant fourni avant le lancement. La JVM publie le bilan
après vérification du côté serveur. Le collecteur relit séparément le reçu
du client par son SHA-256 et vérifie le candidat et cet identifiant.
Le collecteur ne doit pas qualifier deux instances à partir de ce montage local.
Le test ciblé du pilote fournisseur `DirectCampaignTests.test_current_servlet_output_traverses_native_publication_and_collection`
consomme également cet export et le même identifiant. Il exerce son éditeur et
son collecteur natifs avec les enveloppes de fournisseur et le repos simulés.
Réutiliser les preuves inchangées ; renouveler seulement celles affectées par un
changement. Une simulation, une absence de test ou un résultat rouge reste explicite.

## Campagne navigateur BROWSER_UI

Au prévol à l’arrêt, le pilote lit les identités des exécutions de Jobs, puis
chronomètre l’inventaire utilisé avant les changements de modèle du Job. Il
vérifie cet inventaire paginé contre celui du dernier arrêt, puis relit en
détail l’exécution de référence. Ces lectures partagent un maximum de sept
appels et de 120 secondes. La liste courante demande les identités, les
horodatages, les compteurs et les conditions de terminaison. Les exécutions de
la campagne et leurs tâches conservent leurs contrôles détaillés.

Le pilote fournisseur sous `out/m1-2-termination-20261011-01/recette-navigateur.py`
utilise `browser_campaign.py` et `frontend/e2e/shared-oidc-campaign.mjs`.
`RESOURCE_START` vérifie le runtime et le prévol hors ligne de Google Chrome standard. Le signal
READY du prévol est distinct des trois invitations personnelles. `ACTIVATE`
conduit préambule, bindings, invitations A/B/A2, cinq phases navigateur,
fermeture de la famille et repos. `OPEN` utilise le READY et l'autorisation de
la fenêtre personnelle exacte. Avant READY A, après les bindings et à proximité du créneau, vérifier la réponse anonyme
sur la révision du canari. Après les lectures fraîches de confidentialité et de révision, les transferts HTTP préparatoires et leur temporisation disposent ensemble de 65 s. Un seul second GET
avec un nouveau marqueur peut suivre une erreur DNS, de connexion ou une expiration
sans premier octet ni statut, après 2 s et si le budget restant suffit. Chaque tentative
garde son reçu. Un refus TLS, une réponse partielle ou une assertion en échec ferme la campagne.

Pour ces GET uniquement, le pilote lance le curl Windows lié par empreinte, avec le même
fichier de CA que le SDK, sans identité, proxy, redirection ni retry du transport.
Il mesure TCP, TLS et le premier octet, et borne chaque processus à 30 s, fermeture comprise.
Le refus anonyme du callback et la preuve de confidentialité du canari gardent leurs critères.
Après OPEN, chaque compte requiert un nouveau 401 client complet et le marqueur
correspondant dans les journaux de la révision et dans la fenêtre. Le départ garde 31 s
de marge. Un incident de transport à cette étape déclenche le repli. Une seconde mesure
d’horloge est permise seulement si la première réponse valide correspond à un événement
antérieur à OPEN. Le navigateur reçoit GO après validation.

Au signal GO, communiquer le compte prévu et l’adresse Ritomer. Dans la fenêtre
Chrome « Ritomer · campagne A », « B » ou « A2 », Luis choisit « Ouvrir
Ritomer », puis « Se connecter avec Google ». Il termine la connexion dans
l’onglet Google habituel et laisse les fenêtres ouvertes. L’adresse est un
repère pour reconnaître le service. Chaque compte utilise le profil ouvert
pour cette invitation. Le pilote vérifie d’abord le callback Spring de la
fenêtre et de la révision, puis le Workbench et les droits dans ce profil.
Le suivi `client_login:<acteur>` indique le dernier jalon et la condition attendue.

L’image non productive doit contenir le Workbench et le filtre Spring du même
candidat. L’activation introduit trois empreintes éphémères dans
`RITOMER_SHARED_BROWSER_COMMITMENTS` avec l’échéance de l’observateur.
Le retour au repos retire cette configuration. Une nouvelle image et le retour
à la référence antérieure requièrent un périmètre prospectif avant effet.

`COLLECT` utilise `expected_mode=BROWSER_UI`
et le reçu publié après repos. Conserver les contrôles VERIFY_FINAL et
RESOURCE_STOP, dont la vérification de Run MANUAL/0 et SQL NEVER.

Le fichier de campagne doit lier le runtime, le script et la sonde, les
identités attendues et les quatre fichiers des deux tenants. Il est référencé
par SHA-256 par la configuration de remise en service. Les nouveaux records
lient les artefacts, commandes, coûts, dates et avis indépendants. Toute commande
qui engagerait le fournisseur est soumise à ses gardes habituelles.

Lier `campaign_read_quota_project` au projet Ritomer dans le mandat, le prévol,
START et la configuration de campagne utilisée par ACTIVATE et COLLECT. Les
treize GET Org Policy conservent leur liste approuvée et son empreinte. Le SDK
prépare les lectures avec la même identité opérateur. Le prévol exige le droit
`serviceusage.services.use`, les droits de la cible et la présence du projet
attendu dans la requête préparée, y compris sur les pages suivantes.

Le contrôle couvre le GET du projet, les POST Resource Manager de vérification
des permissions du projet et de l’organisation, les deux vues Logging et leurs
droits, les entrées de journaux, les sinks et buckets des deux parents, et les
exclusions du projet. Un HTTP 429 Resource Manager ferme la lecture dès le
premier refus. Le reçu conserve le consommateur si Google le précise. Un
HTTP 200 atteste la disponibilité observée au moment du contrôle.

Pendant le repli intégré et REST séparé, le pilote renouvelle les observations
de confidentialité et SQL si le délai de départ d’un Job est à risque. Il
revérifie les autorisations, l’horloge et les 120 secondes après publication
de la tentative et immédiatement avant le transport. Un refus à cette frontière
conserve la réservation et l’état incertain pour le rapprochement.

Le pilote fournisseur et ses records sont des artefacts
privés de qualification. Une reproduction complète depuis un clone nécessite
ces artefacts et leurs empreintes revues.

Pour les deux cas Windows `normalBrowserCampaign*`, utiliser le poste de
qualification doté du pilote privé `out/m1-2-termination-20261011-01/recette-navigateur.py`
et de ses dépendances revues. Utiliser les variables locales du bloc
ci-dessus avec un nouveau dossier de résultats, la variable
`RITOMER_M12_BROWSER_UI_CONFIG` pointant sur le fragment local
`out/m1-2-termination-20261011-01/BROWSER-UI-CONFIG-78.json`, et le filtre Gradle
`--tests '*SharedOidcBrowserTest.normalBrowserCampaign*'`. La fixture fournit
l'IdP synthétique, les effets Cloud et le stockage local. Le navigateur, Spring
HTTPS, les contrôleurs de contenu et les événements de challenge sont exécutés.
Le reçu final de cette fixture contient les événements d'un seul servlet.

BROWSER_UI mesure le partage dans une révision. La persistance au remplacement
de révision (P5), le refus avant binding (P2) et le refus pour rôle insuffisant
(P3) gardent leurs preuves distinctes. Les verdicts historiques conservent leur date.

## Critères de qualification conservés

La source détaillée reste le [contrat de qualification](../contracts/qualification/shared-session-witness-v1.md).
Cette synthèse ne remplace ni ne réduit ses assertions et les compléments applicables.

| Porte | Résultat à établir sur le périmètre concerné |
|---|---|
| P1 | Réseau, origine HTTPS et callback exacts ; cookies, CSRF et frontières HTTP conservés. |
| P2 | Identités non liées non admises, puis admission après le seul binding autorisé ; absence de création implicite vérifiée. |
| P3 | Identité, tenant et rôles attendus ; A et B dans deux tenants distincts ; refus inter-tenant et droits insuffisants. |
| P4 | Deux `bootId` et deux `instanceId` natifs de la même révision, attribués aux requêtes concernées. |
| P5 | Mêmes pièces et exports relus sur l'autre instance puis après remplacement de révision, sans reconnexion. |
| P6 | Rail JDBC à deux JVM pour la session exacte et le CSRF. Sur Cloud, révocation visible, restauration du binding, nouvelle connexion et accès de B. |
| P7 | Sur Cloud, logout normal, retour anonyme et continuité de B. Le rejeu exact inter-instance Cloud reste non mesuré. |
| P8 | Confidentialité des destinations, journaux, données et stockages vérifiée. |
| P9 | Repos produit, probes désactivées, processus et Jobs cessés, inventaire et état économique conformes au mandat applicable. |

Chaque résultat utilisé pour attribuer une action à une instance est lié à son
propre challenge, événement serveur, statut, révision et instance. Absence, doublon
ou ambiguïté empêche cette attribution. Un refus frontal P1 sans événement
applicatif garde une couche indéterminée et ne constitue pas une preuve P4–P7.
`min2`, un nombre de requêtes, l'effacement du cookie ou l'écran de connexion ne
prouvent pas l'invalidation sur une autre instance. Une cessation réussie ne
transforme pas un scénario refusé ou interrompu en réussite fonctionnelle.

## Conditions techniques et confidentialité

- Conserver Spring Security, les sessions partagées et les protections produit.
  Origine canonique HTTPS, callback OIDC, Host/forwarded, Origin/CSRF et tracking
  COOKIE restent contrôlés ; un diagnostic ne donne aucun droit d'assouplir une garde.
- Conserver le réseau privé, TLS PostgreSQL `verify-full`, la CA et le hostname
  réels exacts, les migrations séparées et les droits runtime sans DDL ni écriture
  de binding ou modification d'audit. Voir le [contrat DB](../contracts/db/shared-oidc-session-v1.md).
- Utiliser le stockage partagé GCS et vérifier ses accès et sa lecture après
  redémarrage et depuis les instances concernées ; `LOCAL_FS` n'est pas admis.
- À l’arrêt, exécuter le prévol `OBSERVE CAMPAIGN_DEPENDENCIES` de la campagne.
  Après sa fermeture vérifiée, convenir du créneau Google. Avant sa première
  mutation, START compare le stock, les capacités et les configurations aux
  références approuvées. Une dérive hors de l’estimation datée et de ses
  réserves suspend l’engagement.
  Le même transport vérifie les droits de START et ACTIVATE, les comptes de service,
  les vues, la confidentialité, le réseau privé et le DNS. Le projet de quota
  Ritomer est transmis aux 13 GET exacts de `ROUTES-ORG-POLICY-NAVIGATEUR-78.json`.
  Les réponses des lectures de disponibilité et des treize contrôles Org Policy
  doivent être complètes dès leur première page. Pour le marqueur, le groupe
  vérifie Run MANUAL/0 et SQL NEVER avant et après la mesure. Dans l’intervalle
  fournisseur configuré, il retrouve l’insertId du témoin synthétique connu sur
  _Default et parcourt jusqu’au bout les deux vues pour un UUID témoin distinct.
  Les deux recherches négatives utilisent les filtres et la pagination du
  canari de campagne. La projection reste limitée aux insertId. Pour la recherche globale du marqueur, parcourir `_Required`
  du plus récent au plus ancien. Lier l’accord existant sur la tolérance de
  24 h au contrat et au pilote de la campagne.
  Pour `_Required`, exiger dans la même requête l’heure d’événement dans
  `[L − 24 h,H + 24 h]` et l’heure d’événement ou de réception dans `[L,H]`.
  Contrôler les bornes consignées dans le reçu. La recherche doit atteindre
  sa dernière page dans les limites de 20 pages et 180 s. `_Default` conserve
  la couverture des réceptions sans limite supplémentaire d’heure d’événement.
  Les lectures de cette vue et celles dédiées aux journaux HTTP gardent
  l’ordre chronologique.
  La présence, l’absence, l’état arrêté et la fermeture du
  groupe conditionnent START. Une erreur ou un résultat incomplet interrompt la
  reprise avant la demande de disponibilité Google. Le contrôle P8 du marqueur
  réellement émis reste obligatoire après activation (voir le contrat de qualification).
  Lier le terminal clos et le reçu de consommation à START. Recueillir ensuite
  la présence de Luis juste avant START et, dans la même réponse, sa disponibilité
  pour le créneau de 60 minutes. Lier ce reçu au prévol fermé, à l’accord et
  aux heures prévues. Le pilote le vérifie avant et après la sonde Chrome.
  Après READY, annoncer à Luis le compte et l’heure limite effective de réponse.
  Une réponse après cinq minutes reste recevable si la fenêtre permet encore
  la suite. Former OPEN sur le READY et la réponse correspondants. La racine
  renouvelle la confidentialité si nécessaire et vérifie la révision avant GO.
  Au signal GO, donner l’adresse et la consigne pour la connexion dans le profil Chrome de cet acteur.
  La transaction personnelle dispose de 300 secondes à partir d’OPEN. Pour une
  campagne configurée avec `limits.verification_seconds = 30`, le pilote réserve
  aussi 30 secondes par acteur pour recevoir la preuve Spring de cette tentative
  et vérifier la session affichée dans le Workbench. La connexion et la fin du
  callback doivent avoir eu lieu avant OPEN + 300 s. Le contrôle technique se
  termine strictement avant OPEN + 330 s, y compris en cas de lecture tardive.
  B attend la vérification de l’identité, du tenant et des droits de A.
  A2 suit la restauration observée dans la limite du bail en cours. En cas
  d’échéance, le conducteur ferme le client et engage la cessation réservée.
- Avant Google, vérifier les sinks projet et hérités, destinations, rétentions,
  exclusions exactes des request logs M12 et canari. Préserver `_Required` et les
  audits administratifs. Un accès refusé ne prouve pas l'absence d'une destination.
- Garder les logs sécurité/session/JDBC/HTTP hors DEBUG/TRACE. Aucun HAR, vidéo,
  état de session exporté, token, query de callback, identité fournisseur ni valeur
  ou empreinte SID/CSRF dans les traces et preuves.
- Upload et image ne contiennent que les octets nécessaires, contrôlés au dernier
  état : pas de preuve privée, environnement, secret, cache ou sortie locale.
  Les images et versions de secrets sont celles liées aux opérations approuvées.
- Les connexions Google restent personnelles, après préparation et signal prévus.
  Un refus fournisseur arrête la voie concernée ; aucune connexion implicite.

## Bornes, cessation et nettoyage

Contrôler l’état technique observé, les secondes Run et Jobs déjà réservées et
la projection datée liée à la décision avant engagement. Cette projection conserve
sa date et son incertitude de facturation.
Le plafond courant et les échéances proviennent du mandat prospectif applicable,
jamais d'un budget historique. Attentes, relances et agents ne remettent pas les
consommations à zéro. Les réserves protégées de repli, d'arrêt économique et de
restitution restent applicables ; ce nettoyage documentaire ne réduit notamment
ni les 330 minutes de repli ni les 30 minutes d'arrêt prévues dans le suivi.

Les contrôles d'expiration, fraîcheur, TTL, consommation, revue distincte et
autorisation applicable restent liés aux objets exacts. Aucun artefact présent
ne s'autorise lui-même.
Un état inconnu ou un délai dépassé appelle le repli applicable, sans rejeu aveugle.

La configuration de campagne peut référencer `job_allocation` par chemin et
SHA-256. Le registre `DIRECT31_JOBS_ALLOCATION` lie son prédécesseur, le record
TIME et la décision owner. Les conditions `Jobs` de cette décision désignent
l'identifiant du registre et le prédécesseur exact, puis les secondes historiques,
le supplément et le cumul. Les pins de configuration couvrent ces objets.
L'admission refuse une diminution des réservations historiques ou un total non
approuvé. Les reçus persistants gardent le registre et les secondes réservées,
y compris après une réponse perdue. Le cas historique sans ce registre conserve
sa limite de 76 500 secondes. Le registre seul ne donne aucune autorisation.

## Reprise de conduite après interruption

Terminer les modifications, tests, modèles de configuration et reviews locaux
avant de fixer l'exécution. Le départ opérationnel exige un principal présent.
Le mécanisme actuel ne fournit pas de réveil automatique à heure fixe. Une attente
dans le runtime du chat ne sert pas de condition pour commencer la préparation.
L'accord fixe une fenêtre d'entrée et les réserves. Après un prévol représentatif
positif et fermé, recueillir la disponibilité personnelle avant START.

Pour la sonde à l’arrêt, le champ `marker_probe_retry_500` exige une décision
liée à la proposition et une configuration OBSERVE de dépendances épinglée.
Le contrôle positif utilise l’identité de l’entrée stdout connue : projet, région,
service, révision, marqueur structuré, identifiant et horodatages fournisseur.
Le pilote valide chaque ligne de la page reçue. Dès que la page confirme
l’identité attendue, il consigne le résultat positif et passe aux recherches
négatives. Chacune doit atteindre sa dernière page sans occurrence.
Les lectures partagent un crédit HTTP 500 à 2 secondes. Seul le contrôle positif
peut utiliser un second crédit à 4 secondes. Un délai indiqué par le fournisseur
ou un diagnostic incomplet impose le report. Le réenvoi conserve la page et
ses paramètres. Les plafonds incluent 20 pages par recherche, 180 secondes
par recherche, 96 envois au total, 600 secondes de travail et 660 de supervision.

À la reprise, relire le suivi puis les chemins de sortie des configurations et
des AUTH concernées. Vérifier les identités de processus et leur résultat natif,
les fichiers `terminal`, `consumed`, les sorties, les intentions et les marqueurs
de tentative. Vérifier leurs empreintes et leur relation avant de former une
commande suivante. Un timeout d'observation ne prouve pas la fin du processus.
Une absence de reçu final ne prouve pas l'absence d'effet fournisseur.

La référence arrêtée de START se choisit dans sa configuration revue. Une
référence `CLOSED_RESOURCE_STOP` lie la source exécutée, la configuration,
l'autorité consommée et les quatre reçus exacts de la cessation précédente.
Le pilote exige leur cohérence, les opérations terminées et les confirmations
Run MANUAL/0 et SQL NEVER. La baseline complète sert à comparer l'état frais ;
la projection METADATA seule ne la remplace pas. Le changement de référence
ne réactive pas l'autorité précédente et ne relâche aucun contrôle de concurrence.

Un prédécesseur clos permet aux opérations REST, RECONCILE et VERIFY_FINAL de
reprendre ses effets, sa cause et ses réservations sous une nouvelle autorité
exacte. Une réponse perdue nécessite de lire l'état de la cible et de rapprocher
l'intention avant toute nouvelle mutation. Conserver les preuves incomplètes.
Le navigateur détenu est fermé par son superviseur ; ACTIVATE tente le repos
produit dans son worker. Le parent OS conserve les délais et publie les reçus
tant qu'il fonctionne. Une disparition forcée peut interrompre ces opérations.

RESOURCE_STOP demeure une invocation distincte, avec cause vérifiée, nouveau
binding et réserve de 1 800 secondes. Ses fichiers et le contrat de cessation
doivent être préparés avant START. La perte du contexte du chat laisse les
résultats sur disque utilisables pour cette reprise. La disparition du parent
OS ou du poste n'est pas couverte par une garantie d'arrêt automatique. La
supervision jusqu'à la cessation est une condition d'admission de la campagne.

Fermer et nettoyer uniquement les ressources détenues et identifiées. Vérifier
identité, propriété et cessation avant retrait ; base et rôle jetables exigent
les identifiants/OID du run. En cas d'ambiguïté, conserver ou mettre en quarantaine.
Aucune suppression globale, adoption par nom, terminaison SQL arbitraire,
restauration fictive ou réouverture publique implicite.

La fermeture du navigateur ne démontre pas l'arrêt des ressources Cloud ni un
coût nul. Vérifier séparément repos produit et arrêt économique. Le dernier état
Cloud historique ne devient pas une observation actuelle par relecture du suivi.

## Suivi et historique

Le suivi courant est `out/m1-2-termination-20261011-01/WORKING-PREFIX-M09-20-34.txt`,
avec les preuves locales FIX74/RACCORD76, le dernier reçu de cessation et la décision applicable.
Les contre-exemples RACCORD73 restent consignés ; ce guide ne les efface pas.
La stratégie générale de tests reste [TESTING_STRATEGY.md](../TESTING_STRATEGY.md).

L'ancienne version intégrale est conservée, octet pour octet, dans
`runbooks/archive/m1-2-shared-nonproduction-avant-nettoyage-20261114.txt`.
Elle est historique : ses commandes, programmes embarqués, horaires, budgets et
autorisations ne sont pas des instructions actives et ne sont pas à recharger
comme prérequis de chaque exécution. Les critères et contrôles actuels ci-dessus
restent obligatoires. Les contrats applicables restent les références pour leurs
domaines respectifs.

## Qualification 054

**[Qualification du 29 décembre 2026](../specs/done/054-internal-alpha-hardening.md) terminée.** Au dernier contrôle à 09 h 51 en Suisse, service au repos en génération 249, Job neutre sans tâche active, copie V29 supprimée et source protégée à l’arrêt. Les [obligations de rétention](#rétention-et-retrait) subsistent. Le départ est consommé. Toute nouvelle exécution exige un accord distinct.

DEV tient le journal privé, contrôle les cibles et assure la cessation. Le Reviewer examine les octets et les preuves. Le CPO examine la portée et les risques. Luis réserve le service et le Job, décide des droits, du coût et du retrait, choisit personnellement ses comptes et réalise les gestes métier. Un changement des octets, des commandes, des conditions ou de l’environnement invalide les accords correspondants.

### Avant le premier geste

- Vérifier au repos l’image, les preuves de 340e, les deux stocks privés, les exclusions de journaux, les droits et la capacité de retrait. La copie V11 historique ne démontre pas la récupération de décisions V29. Conserver la source protégée en `NEVER`, la sauvegarde finale à la demande et les archives. La date du [retrait](#rétention-et-retrait) reste inchangée.
- Utiliser `restoreBackup` une seule fois vers le nom absent `ritomer-m52-054-restore` dans le même projet non productif à Zurich. Recouper opération, heure de création, identité physique, labels, version et protection. Aucune substitution par l’ancienne adresse ou le DNS de la source. VPC privé seul, règle de sortie dédiée /32 TCP 5432 et, si nécessaire, enregistrement A privé. Contrôler le CA régional, le SAN et `verify-full` côté clients.
- Employer le Job existant avec l’opérateur dédié et le JAR historique. Vérifier la cible dès la configuration, les OID, les rôles et les versions de secrets. Aucun import, migration ou nouvel appariement. Rapprocher les sept tables et les historiques de 9938 avant de réactiver les trois générations de liaison inactives sur la copie. Une identité étrangère, un effet incertain ou une donnée inattendue interrompt les parcours.

### Série et exercice

Pour 054, le conducteur annonce l’intervention imminente, puis signale le geste par un son et un bandeau Windows sans saisie. L’agent garde la sortie du conducteur sous surveillance et relaie immédiatement chaque ligne `RITOMER |` dans Codex, y compris le rappel à 45 secondes de la limite si le reçu manque encore. Indiquer le profil, l’action et l’heure suisse. Ne jamais redemander un geste déjà fait. Pendant la campagne, surveiller aussi le reçu local `parcours-primaire.json`. Dès un arrêt pour fenêtre inaccessible, prévenir Luis dans Codex avec le profil concerné et la consigne de ne rien relancer, sans attendre la fin de la cessation.

Ouvrir chaque période par un préavis dans Codex. La première regroupe R1, A1 et B1. Au signal **Ouvrir Ritomer maintenant**, cliquer une fois sous trois minutes. Attendre **GO — Se connecter avec Google maintenant** pour choisir le compte indiqué sous cinq minutes. Garder les fenêtres ouvertes. L’agent confirme chaque reçu sans demander de réponse. Après B1, libérer Luis jusqu’au second préavis pour A2 (même compte que A1) puis 1100. Ne lancer aucune mission à la main.

Les deux premiers parcours personnels en session fraîche sont ceux de la campagne du 27 décembre 2026 ouverte à 15 h 32, A1 puis B1 sur 1098. Conserver les reçus 017/018 et 020/021 comme preuves de gestes uniquement. L’identifiant supplémentaire du ticket 043 a interrompu cette série. Repartir de zéro sur une copie neuve. Pour chaque lancement automatique, comparer d’abord la liste ordonnée du compte à l’historique attendu, puis imposer un UUID neuf et le retrouver au lancement et à la relecture.

R0 désigne la révision suffixée `r1` avec les missions désactivées, R1 celle suffixée `r2` avec les missions activées. Le profil réviseur R1 est une fenêtre distincte de ces noms de révision. Les deux révisions utilisent le même digest et la même V29. Chaque révision reçoit un canari et deux connexions avec fenêtres personnelles de cinq minutes disjointes, soit 4 + 20 + 20 événements. Refuser toute saturation au 64e événement, trou de séquence ou échéance dépassée. Ne jamais automatiser le choix Google. Admettre le réviseur et A1 sur R0, puis B1 et plus tard A2 sur R1. Garder A1 hors du premier plan pendant son inactivité.

| Rang automatisé | Profil | Compte |
| --- | --- | --- |
| 1, 2 | A1 puis B1 | 1098 |
| 3, 4 | A1 puis B1 | 1099 |
| 5, 6 | A1 puis B1 | 1098 |
| 7, 8 | A1 puis B1 | 1099 |
| 9 | B1 | 1098 |
| 10 | A2 après expiration de A1 | 1099 |

Sur les deux dossiers, 1098 présente une cible ambiguë et 1099 manque de justificatif. Ces abstentions exercent la chaîne complète jusqu’au refus de proposer. Pour les décisions positives et négatives, réutiliser et relire la correction de A/1000 et le rejet de B/2000 acquis en 053. La série mesure la répétabilité sur ce corpus synthétique. Elle ne mesure ni l’exactitude sur des dossiers réels ni dix validations humaines.

Avant B1, le pilote tente de réduire le portefeuille A1 identifié dans le processus Chrome du témoin. Le laisser en arrière-plan. Un retour au premier plan peut relancer le bootstrap et renouveler la session ou recevoir son expiration. Après les deux premières missions, vérifier les refus croisés, le sélecteur étranger et le rôle du réviseur. Après la septième, attendre 1 810 secondes sans solliciter A1. Maintenir B1. Le témoin A1 doit recevoir sur `/api/me` un 401 `SESSION_EXPIRED` puis un 401 `AUTHENTICATION_REQUIRED` dans cet ordre. Un reçu incomplet ou ambigu interrompt la série. Vérifier la continuité avec A2. Ne jamais rejouer une intention incertaine.

Rapprocher les sondes, les journaux natifs et les compteurs Cloud Monitoring. La panne après consommation est un test local. Sur Google, horodater l’exercice, ramener 100 % du trafic à R0 sous contrôle de génération, vérifier les refus sur A2 et B1.

Au signal, Luis effectue son troisième parcours personnel en session fraîche A2 sous trois minutes. Recharger le portefeuille → dossier -A → Mapping → Rechercher un compte → 1100 Clients → Rechercher une rubrique → Trade receivables → Cible → BS.ASSET.TRADE_RECEIVABLES → Affecter une fois. Relire l’affectation avant de repasser à 100 % sur R1 et de lancer automatiquement la onzième mission sur A/1098 hors série. Contrôler l’audit de la saisie, les 55 événements et leurs audits, les décisions précédentes et l’absence de tout autre écart. Ce retour arrière porte sur la configuration. Il ne prouve ni un retour de version applicative, ni un retour de schéma, ni une panne réelle du fournisseur.

### Arrêt normal ou incident

Fermer les profils. Ramener le service à son état initial, vérifier le Job neutre et sans tâche, révoquer les trois liaisons activées, attendre l’expiration et vérifier la purge sous verrou. Retirer les comptes temporaires par identité, désactiver les versions et restituer les politiques IAM. Retirer uniquement les objets réseau attribués. Arrêter la copie puis, sur accord explicite, retirer sa protection et supprimer cette seule copie sans sauvegarde finale après contrôle de son identité et de l’absence de sauvegarde résiduelle. Relire deux fois le repos et les protections de la source.

Une intention enregistrée interdit un nouvel envoi. Après interruption, seule la reprise de cessation liée au même dossier privé peut rapprocher les reçus et terminer les retraits attribuables. Une réponse absente, une mutation concurrente ou un retrait non prouvé interdit de déclarer le repos. Consigner la cause primaire et les retraits encore ouverts séparément. Alerter le CPO en cas de coût ou d’exposition résiduelle. Ne jamais élargir les droits ou désactiver les protections de la source pour finir.

## M5.1 en non-production

La [qualification du 23 décembre 2026](../specs/done/053-shared-m4-decision.md) a laissé la base synthétique en V29. Au dernier contrôle, Cloud Run était en mode manuel à zéro, Cloud SQL en `NEVER` et le Job opérateur neutre et inactif. L’arrêt conserve les données et les coûts de stockage peuvent continuer.

### Rétention et retrait

La rétention initiale de 30 jours expire le **12 janvier 2027 à 12 h 59 min 49 s, heure de Zurich**. La sauvegarde finale ne prolonge pas ce délai. Aucune purge automatique n’est établie.

- Avant l’échéance, inventorier les données de l’instance dédiée, les copies isolées, les sauvegardes automatiques et à la demande et les exports Storage. Décider explicitement du retrait à l’échéance ou d’une prolongation autorisée.
- Restaurer toute ancienne sauvegarde sur une cible isolée. Les sauvegardes automatiques peuvent contenir des accès temporaires. Retirer les comptes et droits temporaires restaurés, fermer les sessions et révoquer les liaisons avant toute remise en service. Vérifier les retraits, les droits effectifs, les décisions et les audits. Ne jamais écraser la source en présence d’écritures inexpliquées.
- Vérifier l’attribution et les dépendances des versions et contenants de secrets, du compte de service, des rôles, du DNS et des règles réseau dédiés. Ne retirer que les éléments devenus inutiles, sur autorisation distincte. Préserver les preuves, les ressources partagées et les artefacts réutilisables. Consigner le résultat des retraits et les frais résiduels.

### Repères pour une intervention autorisée

Le profil partagé conserve la session JDBC M1 et le frontend embarqué. Les missions sont désactivées par défaut. Toute nouvelle intervention exige une autorisation liée à l’artefact exact, à son empreinte, à la cible et à la commande. Sur la base existante, vérifier l’état avant reprise et conserver les dossiers, imports et décisions. Les étapes d’initialisation ci-dessous ne sont pas à rejouer.

- Avant migration, identifier le responsable, réserver une fenêtre sans trafic, vérifier sauvegarde et restauration, tenants synthétiques et durée de conservation. Relever la version de départ. Les modes M1 continuent de vérifier le schéma V11.
- Sur la cible autorisée, `m5-migrate` accepte V11, V28 ou la répétition sur V29. Il contrôle l’inventaire, applique les migrations jusqu’à V29, installe les droits et prépare les identités. Un échec maintient la fenêtre fermée.
- Préparer un dossier brouillon par tenant avec l’import des six comptes du corpus M4 et la taxonomie V2. `m5-register` fixe les deux dossiers existants via `RITOMER_M5_FOLDER_A` et `RITOMER_M5_FOLDER_B`. `m5-bind` et `m5-revoke` conservent le protocole M1 pour A, M5B et M5R. `m5-probe` contrôle les droits du runtime et la vérification TLS. Conserver uniquement des preuves expurgées.
- Le profil `shared-internal` peut ouvrir les missions via `RITOMER_M5_SHARED_MISSIONS_ENABLED=true`. Désactiver le drapeau ferme les missions. Le retour à un schéma antérieur exige une restauration autorisée.
- La tâche Gradle opt-in `m51SharedPostgresProbe` attend PostgreSQL 17 sur 127.0.0.1:15453, une base vide `ritomer_m51_probe`, un rôle `ritomer_m51_probe_owner` autorisé à créer dans public et un rôle `ritomer_m51_probe_runtime` disposant de USAGE seul sur public. Les deux rôles sont non privilégiés. Lier la base jetable au commentaire `M51_DISPOSABLE:<uuid>`, à son OID et au démarrage du cluster en millisecondes UTC. Réserver les variables `RITOMER_M51_PROBE_*` au processus autorisé et vérifier le nettoyage après l’essai.
