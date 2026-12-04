# Journal des ajustements d'exercice — contrat candidat

Un brouillon appartient à une fiduciaire, un dossier et un exercice. Les versions de brouillon et la révision des écritures appliquées sont distinctes. Une édition emploie la révision attendue. La confirmation humaine porte sur le contenu exact du brouillon, la version importée, les soldes projetés et la révision du journal. Les montants sont décimaux.

Le service d'application doit relire et verrouiller le dossier, vérifier les droits, la période, les comptes admissibles, l'équilibre, les montants de départ et la base avant toute application. Une application, l'avancement de la révision et son événement d'audit constituent une transaction. Une clé de commande liée à la fiduciaire, au dossier, à l'auteur, au contenu et à la base permet de relire son résultat. Deux contenus différents sous la même clé produisent un conflit.

Les écritures appliquées restent consultables sur leur base. Une correction engage une contrepassation unique liée à l'original et motivée. Le remplacement suit la commande d'application habituelle. Un nouvel import conserve les anciens effets dans leur historique. Les projections financières, les justifications et les packs utilisent une même base comprenant la révision du journal. Les copies remises restent immuables.

La campagne JOURNAL_JDBC/1.0 a vérifié les brouillons V13, leur simulation et leur traçabilité après redémarrage sur PostgreSQL jetable. V14 rattache chaque application à une révision immuable et chaque contrepassation à une seule application du même import. La déclaration de préparation mémorise l’empreinte des brouillons ouverts et la révision du journal. Les preuves de campagne V13 et les tests de domaine V14 ont des périmètres distincts.

Le profil local combiné confie au module missions la migration de l’historique commun V1 à V27. Les gardes d’identité de la base et du rôle, de configuration Flyway et de verrou de processus sont décrites dans le [contrat des missions](agent-missions-v1.md).
