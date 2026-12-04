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
