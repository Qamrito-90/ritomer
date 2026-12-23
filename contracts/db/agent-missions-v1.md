# Missions locales M3

Le profil local ordinaire conserve V1 à V11. Pour la campagne M3 autonome, la base jetable `ritomer_m3_050` configure le Flyway de l'application avec `classpath:db/migration` puis `classpath:db/m3-local`. V12 utilise la même DataSource et la même table `public.flyway_schema_history`. Le profil local, la session et le simulateur sont obligatoires. Le scheduler de réconciliation accompagne l’activation locale des missions. La démo fixe `ritomer.missions.demo-duration=PT2M` et conserve l'échéance UTC de chaque lancement.

`agent_mission` conserve l'objectif, l'acteur et le rôle comptable, le compte, le dossier, les plafonds et leur consommation, l'état, la proposition et la révision. Le snapshot JSON est typé par le domaine. La FK composite protège le tenant du dossier. Une seule mission ouverte par (tenant, dossier, acteur, compte) ; un même UUID de tentative ne peut être réservé par deux missions. Une revue porte sur l'UUID et la version de la proposition et la révision courante de la mission. Les deux lectures comptées sont les outils v1. Les relectures déterministes des préconditions de sécurité et de décision sont indépendantes de ce quota.

`agent_mission_event` conserve la séquence append-only par (tenant, mission, révision), l'heure, l'auteur humain ou système, l'action et la version de proposition concernée. Transition, événement et audit métier partagent la transaction applicative. Le verrou dossier utilisé par l'import et le mapping précède le verrou mission. Une relecture GET ne crée aucun événement. L'accord et le rejet n'appellent aucun service d'écriture comptable.

Une transaction réserve l'UUID et l'empreinte d'une autorisation M3 en source SIMULATOR. M2 crée exclusivement son marqueur avant transport et écrit le reçu expurgé après la tentative. Les deux supports ne sont pas transactionnels entre eux. Le contrôle de reprise consulte uniquement l'intention PostgreSQL et ses fichiers privés. Un reçu ne contient pas la proposition. La transaction finale enregistre ensemble la proposition, sa version, l'attente et l'audit.

| État observé au redémarrage | Résultat |
|---|---|
| Attente valide, avant échéance | La proposition reste consultable après reconnexion du même acteur. |
| Étape interrompue avant consommation vérifiable | INTERRUPTED et motif dans l'historique. |
| Consommation avérée ou incertaine sans résultat durable | UNKNOWN_RESULT, avec distinction du marqueur, reçu ou preuve incohérente. |
| Échéance atteinte | EXPIRED, avec observation de consommation pour une inférence interrompue. |
| État terminal | Aucun changement, même en présence d'une réponse tardive. |

Le démarrage de démonstration possède un seul processus backend sur la base et les marqueurs privés pendant toute la campagne. L'arrêt du service interrompt le traitement. Toute nouvelle tentative exige une nouvelle mission explicite et une nouvelle autorisation de simulateur. La campagne M3-050-BUSINESS-20261203 a qualifié ce comportement localement sur PostgreSQL. La [PR #138](https://github.com/Qamrito-90/ritomer/pull/138) a livré ce lot sur `main`.

## Dossier de closing intégré en local

L’activation explicite de `ritomer.closing-missions.enabled=true` réunit V12 et les migrations du journal dans un seul historique Flyway V1 à V27. L’environnement exige le profil local exclusif, une seule DataSource, la base et le rôle `ritomer_ux_m3` sur 127.0.0.1:15471, le schéma public, le verrou du processus et le simulateur. Le démarrage accepte une cible neuve ou un historique complet validé. La réconciliation des missions s’exécute sur la même base après redémarrage. L’accord sur la proposition reste un acte distinct de l’affectation manuelle.

## Décision M4 sur dossier synthétique

Dans la configuration combinée, V28 étend l’historique complet V1–V27 validé par Flyway. Le profil M3 autonome demeure en V12 et n’utilise aucune colonne V28. Les snapshots antérieurs sans mode se lisent en REVIEW_ONLY. Un accord AGREED, même décidé après migration sur une mission existante, conserve le compte libre.

Une nouvelle mission du dossier M4 possède le mode ASSIGNMENT. Une transaction verrouille le dossier puis la mission, confirme l’autorité de session, l’import, la ligne libre, le catalogue et la proposition. ACCEPT applique la cible persistée. CORRECT exige une autre feuille admissible. Le reçu associe la révision de base, l’action, la cible proposée et la correction éventuelle, l’UUID d’affectation et sa cible, l’acteur, l’heure et l’empreinte. La cible effective et l’UUID sont relus dans la projection après l’upsert. REJECT conserve un reçu sans affectation. Un événement append-only conserve le reçu de chaque décision. L’audit MISSION_ACCEPT ou MISSION_CORRECT retrouve MANUAL_MAPPING.CREATED par tenant et UUID d’affectation. La suppression manuelle ultérieure conserve ces traces.

Le rejeu identique, dans le même scope, retrouve le reçu. Une action ou une cible concurrente divergente sur la même révision donne 409. Un dossier archivé reste consultable. Les GET ne produisent aucun événement. La fiche distingue la décision historique de l’affectation actuelle. [Qualification locale de la spec 052](../../specs/done/052-m4-mapping-assistant.md#qualification-locale)

## Shared-internal M5.1 candidate (V29)

The operator registers two existing closing folders in `m5_mission_folder`, one per synthetic tenant, in slots A and B. The registry excludes both historical local folder IDs. The composite foreign key binds each shared mission to its tenant's registered folder. Historical rows retain their snapshots, event receipts and nullable shared folder. Both REVIEW_ONLY and ASSIGNMENT retain their existing meaning.

A dedicated connection holds a PostgreSQL transaction advisory lock keyed by tenant and mission. A separate business transaction locks the folder and mission, then commits consumption before dispatch. Conditional transport writes bind tenant, folder, actor, account, mission, trial, request digest, RUNNING state and revision. The private consumption marker and typed transport outcome are separate from the human decision receipt.

A competing worker defers while the guard is held. After release it rereads the locked row. An unused reservation becomes INTERRUPTED. Consumption without a durable mission result becomes UNKNOWN_RESULT, including when a transport receipt exists. Recovery never resends. The decision, history, audit and any assignment commit together. An identical decision retry returns the stored receipt.
