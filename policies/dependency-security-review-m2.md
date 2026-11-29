# M2 — Revue de la dépendance OpenAI Java

## Mandat local

```text
OWNER_DECISION_RECORD
DECISION_ID=M2-048-LOCAL-20261128
DECISION=APPROVE_WITH_CONDITIONS
DECIDED_BY=Luis Allauca
DECISION_DATE_UTC=2026-11-28T13:22:51Z
AUTHORIZED_ACTION=Implémenter et éprouver localement le lot 048.
AUTHORIZED_SCOPE=Plan M2 et complément « décision sur le lot local », fichiers énumérés dans la spec 048.
BOUND_OBJECT=Plan et complément sur f830ac5974b18b3dde500faaea5a27dc191c7fc0 ; PR, artefact d'exécution sensible et production NON_APPLICABLE.
CONDITIONS=Revue préalable de la version exacte en Gradle isolé ; fournisseur simulé sur 127.0.0.1 ; aucune clé réelle ; zéro appel OpenAI ; 0 CHF ; 72 heures calendaires depuis la décision, échéance 2026-12-01T13:22:51Z, revues et attentes comprises.
ACCEPTED_RESIDUAL_RISKS=L'acceptation de la requête par OpenAI et la qualité de classement d'un modèle réel restent à démontrer séparément.
EXPLICITLY_NOT_AUTHORIZED=Livraison GitHub, exécution fournisseur réelle, production.

AUTHORIZATION_RECORD
TYPE=IMPLEMENTATION_AUTHORIZED
STATUS=YES
RECORD_ID=M2-048-LOCAL-20261128
BOUND_OBJECT=Plan M2 et complément « décision sur le lot local » sur f830ac5974b18b3dde500faaea5a27dc191c7fc0.
BOUND_SCOPE=Lot 048 local exclusivement, file-set fermé de la spécification.
CONDITIONS=Conditions de la décision M2-048-LOCAL-20261128 ci-dessus. L'ajout au build dépend du résultat de revue du SDK exact.
```

## Évaluation

Candidat exact : `com.openai:openai-java:4.111.0`, publié le 20 novembre 2026. OpenAI maintient la bibliothèque et publie des versions et des avis de sécurité. Le fournisseur ne garantit pas ici un délai de correctif. Le propriétaire de la dépendance est l'équipe backend Ritomer. À réception d'un avis affectant ce chemin, désactiver la capacité locale, qualifier la version corrigée et renouveler cette revue avant réactivation. [POM](https://repo.maven.apache.org/maven2/com/openai/openai-java/4.111.0/openai-java-4.111.0.pom) · [Source épinglée](https://github.com/openai/openai-java/tree/v4.111.0)

Le projet Gradle isolé reprend les dépendances et les BOM du build sur la base approuvée. Sur JDK 21.0.10 sans Docker, le témoin résout 179 JAR, le candidat 190. Les 11 ajouts pèsent 78 239 852 octets. Le graphe propre au SDK compte 23 composants, dont 22 sous Apache-2.0 et slf4j-api sous MIT. L'inventaire (coordonnées, tailles, SHA-256 et présence dans le témoin) a l'empreinte `6f3bd7b27f873c23948ee07e9e9871c8487b755966b29845540b3a173fda6baa`. Le SDK expose directement le format JSON strict de Chat Completions et le modèle retourné. Spring AI demanderait de qualifier sa couche de conversion en plus du transport. M2 retient une seule dépendance directe derrière le port applicatif.

OSV a répondu pour les 23 coordonnées exactes le 28 novembre. 21 résultats vides. Quatre avis pour jackson-core 2.19.4 et douze pour jackson-databind 2.19.4, déjà présents avec les mêmes octets dans le témoin. Leur exposition doit être évaluée même dans ce cas. Les chemins visés comprennent les parseurs asynchrones ou DataInput, les coercitions numériques depuis des chaînes, les annotations de visibilité et d'identité, le typage polymorphe et les conversions de types réseau, fichiers ou calendrier XML. Le SDK lit un InputStream vers ChatCompletion de type fixe. L'admission se limite à des réponses synthétiques contrôlées, de taille bornée avant Jackson, et à un décodage strict de la sortie vers un arbre JSON. Tout élargissement des sources, du transport, des types ou de l'environnement exige une nouvelle analyse. Le lot ne qualifie pas l'ensemble des usages Jackson de Ritomer.

La sonde exécute le vrai client avec le schéma et le prompt du lot, transport HTTP exclusivement sur 127.0.0.1, port numérique, sentinelle publique locale, proxy désactivé, aucun redirect ni retry (SDK et OkHttp), logs et télémétrie désactivés. Le test couvre succès et usage simulé, redirection, indisponibilité, délai borné et rejet au-delà de 16 Kio décompressés avant analyse. Cinq requêtes pour cinq opérations, zéro relance, zéro suivi de redirection. La durée de construction du client est une mesure locale indicative. Le JAR est compatible avec le JDK de la cible, mais le démarrage sur Cloud Run n'a pas été mesuré. Le fournisseur reste simulé, sans DNS externe, TLS distant, provisionnement, clé réelle ni coût facturé.

Les entrées, le build isolé, les inventaires, les réponses OSV et les sorties de la sonde sont dans le Fresh Evidence Pack local de 048. Une revue technique distincte sur ces octets précède l'ajout.

**Décision technique locale du 28 novembre 2026 — PASS_WITH_RESIDUAL_RISK.** La première revue a détecté une réémission possible sur HTTP 503 avec `Retry-After: 0` et un test de taille non discriminant. Le transport corrigé marque le POST non rejouable. La sonde vérifie un JSON valide compressé dépassant la limite décompressée et le motif spécifique du rejet. La seconde revue distincte a relu les 23 JAR et exécuté la sonde corrigée. SHA-256 de Probe.java `b3da9bb9bb6831971a95f8fd3c123860345535c9e6d042fb3cc545254ead7e00`, sortie `b937c93167675e076c7a12c32a3a6c25c002c7727525a45aae3ba9fd484d774c`. Cinq POST constatés, dont le 503 immédiat, sans réémission. Les deux findings sont clos pour la dépendance isolée. L'ajout est admis exclusivement avec ce confinement, à vérifier sur le produit. Risques résiduels : avis Jackson préexistants, poids et démarrage. Revue `AI_GENERATED_REVIEW`, `NOT_HUMAN_SIGNED`, `FUNCTIONAL_INDEPENDENCE_ONLY`.
