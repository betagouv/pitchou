# Pitchou

Mieux contrôler les dérogations d'espèces protégées

## Installer

Installer [docker](https://docs.docker.com/engine/) et [docker-compose](https://docs.docker.com/compose/)
Peut-être via [Docker Desktop](https://docs.docker.com/desktop/), bonne chance !

## Architecture

Front-end en Svelte
Back-end en Node.js
Base de données Postgres

The [external API guide](documentation/external-api.md) covers the versioned contract and access for partner services.

Le serveur récupère les données des dossiers via [l'API Démarche Numérique](https://doc.demarches-simplifiees.fr/api-graphql). Il en fait une sauvegarde régulière, parce que Démarches Simplfiées ne sauvegarde les données que temporairement (1 an pour le moment, nous allons demander 5 ans)

## En dév

Docker Compose publie les ports de PostgreSQL, pgAdmin et RustFS sur `127.0.0.1`
en développement et en test. Si vous changez un port dans `compose.dev.override.yml`
ou `compose.test.override.yml`, gardez cette adresse dans la règle, par exemple
`"127.0.0.1:5434:5432"`. Recréez les conteneurs concernés pour appliquer le changement.

En dev, on peut lancer `pnpm run dev` pour lancer le tout.\
Le repo est synchronisé dans le conteneur du serveur via un volume.\
Les données de la base de données sont sauvegarder dans un volume dans le repo (pour faire des test facilement)

http://localhost:2648/
http://localhost:2648/saisie-especes

### Créer une migration

exécuter `knex migrate:make <nom de la migration>`
modifier les fonction `up()` `down()` du fichier `./migrations/XXX-nom.js`

[documentation sur les migrations knex](https://knexjs.org/guide/migrations.html)

### Réinitialiser les données de développement

Lancez les services avec `just docker-up`. Utilisez les valeurs de
[`.env.example`](.env.example) pour `DATABASE_URL`, `AWS_ENDPOINT_URL_S3` et `S3_BUCKET`.
Si vous avez changé les ports dans `compose.dev.override.yml`, reportez-les dans ces URL.
Les hôtes acceptés sont `localhost` et `127.0.0.1`.

Avant toute écriture, `just data-clear`, `just data-reset` et `just data-seed` vérifient que
PostgreSQL et RustFS appartiennent au projet Compose de ce répertoire et que la base
`especes_pro_3731` et le bucket `pitchou-dev` répondent. Les commandes `just db-migrate-down`,
`just db-migrate-up` et `just db-migrate-latest` vérifient uniquement le service PostgreSQL.
Ces vérifications nécessitent un socket Unix Docker local et des ports publiés sur `127.0.0.1`.

### Analyse statique

`just check-lint` lance Oxlint sur le JavaScript, le TypeScript et les blocs script des composants
Svelte. Cette vérification fait partie de `just check` et de la CI. La configuration se trouve dans
`.oxlintrc.json`. Les types générés et les fichiers DSFR copiés dans la documentation sont exclus.

`just format` applique Oxfmt et `just check-format` vérifie le formatage sans modifier les fichiers.
La configuration se trouve dans `.oxfmtrc.json`, avec les exclusions des fichiers générés et des
données locales. Le formatage Svelte est activé, avec une indentation de deux espaces pour les
blocs script et style.

`svelte-check` vérifie les composants Svelte, y compris
leurs templates. Oxlint utilise les règles de correction sans analyse des types pour le moment.
Les règles supplémentaires imposent des objets `Error`, la conservation de leur cause, des
comparaisons strictes sauf pour `== null`, et vérifient plusieurs usages des promesses.

Les fonctions sont limitées à 75 lignes, hors commentaires et lignes vides. Cette limite ne
s'applique pas aux tests, à leurs helpers, aux migrations ni aux seeds.

Les règles Vitest ciblent les fichiers de test. Elles refusent notamment les tests `.only` ou
`.skip`, les titres identiques et les assertions asynchrones sans attente. Les messages de
diagnostic dans `expect(valeur, message)`, le helper `expectTracking` et les assertions de
nettoyage dans `afterEach` sont reconnus. Les règles sur les assertions conditionnelles et les
types explicites de tous les mocks ne sont pas activées : nos tests paramétrés ont des attentes
différentes selon le cas, et Vitest sait inférer les types des mocks.

Les commentaires de désactivation devenus inutiles font échouer le lint.

### Types

Pour régénérer tous les types :
`just generate-types`

#### Regénérer les types des tables SQL

exécuter `just generate-types-db`
Les types sont crées dans le dossier `./scripts/types/database/public`

#### Re-générer les types à partir du schéma DS

`just generate-types-ds`

Cette commande télécharge aussi la dernière version du schéma avant de créer les types.

Pour éviter le téléchargement et créer les types à partir du fichier schéma existant dans le repo :
`just generate-types-ds-local`

### Pour pgadmin

Pour se connecter au serveur postgres depuis un container : ce container doit être exposé au réseau et utiliser `postgres_db` (le `container_name` de la base de donnée Postgres) comme hostname

URL pour pgadmin en dev :
`http://localhost:5050/`

### Visualiser la documentation en local avec Jekyll

La documentation (dossier `docs/`) est déployée en production sur GitHub Pages, qui utilise Jekyll pour transformer les fichiers `.md` en site web statique.

Pour visualiser la documentation **en local** (avant de pousser sur GitHub), vous pouvez utiliser Docker pour lancer un serveur Jekyll identique à celui de GitHub Pages.

Construire l'image Docker Jekyll

```sh
cd docs
docker build -t mon-jekyll .
cd ..
```

Lancer le serveur Jekyll en local

Toujours depuis la racine du projet :

```sh
docker run --rm -p 4000:4000 -v "$PWD/docs":/srv/jekyll -e PAGES_REPO_NWO="dev" mon-jekyll
```

Le site sera accessible à l'adresse :
[http://localhost:4000/](http://localhost:4000/)

### Tests et CI

Voir [la documentation CI et déploiements](documentation/ci.md) pour lancer les mêmes
contrôles que GitHub avec `just ci`, préparer les services jetables et installer Firefox
et Chromium. Elle décrit aussi les contrôles requis et les responsabilités de Scalingo.

## En prod

Le `Procfile` lance `bash scripts/start.sh`. `PITCHOU_APP` sélectionne instructeur ou admin.

L'application est déployée sur Scalingo

Le buildpack installe la version de pnpm déclarée dans `package.json`. Les commandes de démarrage
et les tâches planifiées utilisent directement `pnpm` pour éviter un téléchargement par Corepack
au démarrage des conteneurs.

Nous utilisons [l'outil ligne de commande de Scalingo](https://doc.scalingo.com/platform/cli/start)

### Stockage objet (S3)

Les fichiers sont stockés dans un bucket S3 (Outscale OOS), variable `S3_BUCKET`. Les deux apps
fonctionnent pareil : le navigateur demande une URL signée à l'app, envoie le fichier directement au
bucket sous `pending/`, puis l'app le copie sous `files/` (ou `changelog/`) quand la fiche qui le
référence est enregistrée. La taille maximale par fichier est `MAX_UPLOAD_SIZE` (1 Go par défaut).

Le serveur détermine la clé temporaire à partir de l'identifiant d'envoi, de l'application et
du compte connecté. Instructeur inclut aussi le dossier. Admin permet de charger des pièces
avant la création du dossier. Les fichiers déjà enregistrés conservent leurs clés.
Lors du déploiement, terminer les envois en cours avant la bascule ou les renvoyer ensuite.
Les anciennes clés temporaires ne permettent pas de vérifier le compte à l'origine de l'envoi.

Le bucket de chaque environnement se prépare en passant les origines des deux sites dans la même
commande. En local :

```sh
just aws-bucket-setup http://localhost:5173 http://localhost:5174
```

Sur Scalingo, avec l'app instructeur (exemple pour staging) :

```sh
scalingo --region osc-secnum-fr1 --app pitchou-staging run 'pnpm --filter @pitchou/server exec node scripts/setup-bucket.ts https://staging.pitchou.incubateur.net https://staging.admin.pitchou.incubateur.net'
```

La commande agit sur le bucket `$S3_BUCKET` de l'environnement où elle tourne. Si l'app joint le
stockage par une adresse que le navigateur ne peut pas atteindre, `S3_PUBLIC_ENDPOINT_URL` est
l'adresse écrite dans les URL signées.

### Authentification du webhook Brevo

Le webhook de suivi des mails CNPN accepte uniquement l'en-tête
`Authorization: Bearer <secret>`. Le secret doit correspondre à la variable serveur
`BREVO_WEBHOOK_SECRET`.

[Brevo documente la configuration Bearer](https://developers.brevo.com/docs/secured-webhooks).
Les champs correspondants lors de la création ou de la mise à jour du webhook sont :

```json
{
  "url": "https://<hote-instructeur>/api/webhooks/brevo",
  "auth": {
    "type": "bearer",
    "token": "<valeur-de-BREVO_WEBHOOK_SECRET>"
  }
}
```

Conserver les événements transactionnels suivis : `delivered`, `opened` et
`uniqueOpened`. Cette dernière valeur de configuration correspond à `unique_opened`
dans les notifications reçues.

Les mails portent un tag `pitchou-env-staging` lorsque `PUBLIC_PITCHOU_ENV=staging`,
`pitchou-env-production` sinon lorsque `NODE_ENV=production`, ou `pitchou-env-development`
en local. Chaque webhook ignore les événements d'un autre environnement avec HTTP 204,
sans accès à la base ni envoi d'accusé de lecture. Sans tag d'environnement, seuls les
événements correspondant à un envoi enregistré localement sont traités ; les événements
inconnus reçoivent HTTP 204 plutôt qu'une demande de nouvelle tentative.
Brevo transmet toujours les notifications aux deux URL si elles utilisent le même compte.

Pour le test fonctionnel, utiliser un compte instructeur autre que le compte de
démonstration, dont les envois CNPN sont bloqués sur staging. Envoyer vers une adresse
de test, vérifier les destinataires en copie, puis contrôler les statuts de livraison
et d'ouverture et l'accusé de lecture. Vérifier aussi que les outils de logs et de
suivi d'erreurs masquent l'en-tête `Authorization`.

### Base de données

On utilise une base de données Postgres 15.7 en prod

#### Backups

Scalingo fournit des backups
https://doc.scalingo.com/databases/postgresql/backing-up

Actuellement, on a un backup quotidien des 7 derniers jours, un backup hebdomadaire des 4 dernières semaines et 10 backups manuels

##### Restorer un backup en local

**Récupérer le dernier backup**

```sh
cd backups

# Télécharger le dernier backup
scalingo --app especes-protegees --addon postgresql backups-download

# Dézipper le fichier .pgsql
tar -xf <nom_fichier>.tar.gz
# ignorer le message qui dit "tar: Suppression de « / » au début des noms des membres"

ll # afficher le nom du fichier .pgsql
cd -
```

**Restore le dernier backup**

```sh
# Supprimer la base de données existante
docker exec postgres_db dropdb -f --username=dev especes_pro_3731

# Recréer la base de données
docker exec postgres_db createdb --username=dev especes_pro_3731

# Restore des données
docker exec postgres_db pg_restore --no-owner --no-privileges --dbname=especes_pro_3731 --username=dev --jobs=6 /var/lib/pitchou/backups/<nom du fichier>.pgsql
```

##### Restorer un backup en prod

On peut faire un restore en un clic d'un backup dans l'onglet `BACKUPS` du dashboard de l'addon PostgreSQL

Sinon, on peut suivre la [procédure de la documentation Scalingo](https://doc.scalingo.com/databases/postgresql/restoring)

## Outils

### Migration base de données

`scripts/start.sh` applique les migrations avant le démarrage instructeur. Admin partage
la base et ne lance pas de migration. Voir les risques de démarrage et de rollback dans
[la documentation CI](documentation/ci.md#déploiements-scalingo).

Pour aller en arrière et en avant d'un cran dans la liste des migrations :
`just db-migrate-down`
`just db-migrate-up`

### Fabriquer la liste des espèces protégées

pour les autocomplete de saisie espèces notamment

`node outils/liste-espèces.js`

### Ajouter une espèce manquante

Dans le fichier `data/sources_especes/espèces_manquantes.ods` ajouter l'espèce avec son identifiant INPN (CD_NOM), nom latin (LB_NOM), nom vernaculaire (NOM_VERN) et sa justification légale (LABEL_STATUT).

Puis lancer `node outils/liste-espèces.js` pour régénérer une liste d'espèces complétée.

### Ajouter une espèce ministérielle ou une espèce CNPN

Dans le fichier `data/sources_especes/espèces_ministérielles_cnpn.ods` ajouter l'espèce avec son nom scientifique et son nom vernaculaire dans la feuille correspondante. Attention, le nom scientifique doit être exactement le nom latin renseigné dans la colonne `LB_NOM` du fichier `espèces_manquantes.ods`.

Puis lancer `node outils/liste-espèces.js` pour régénérer une liste d'espèces à jour.

### Synchroniser dossiers récemment modifiés de Démarche Numérique

#### En dev

`just sync-ds` (dernières heures par défaut)

`just sync-ds 2025-06-01` (synchroniser les dossiers modifiés depuis le 1 juin 2025)

`just sync-ds 2024-01-01` (synchroniser tous les dossiers, date très distantes)

#### En prod

##### Synchronisation régulière

Scalingo lit le même [fichier de planification](cron.json) sur les deux applications. Seule l’application avec `PITCHOU_APP=instructeur` exécute les tâches. Elle synchronise les dossiers récemment modifiés dans DS toutes les dix minutes.

Une seule synchronisation peut importer les dossiers d’une même démarche à la fois. Si une synchronisation est déjà en cours, la tâche sans `--lastModified` passe son tour sans modifier la date du dernier succès. Une synchronisation lancée depuis la page « Tech » d’Admin ou avec `--lastModified` attend son tour et conserve la date demandée.

La tâche planifiée relit les 12 dernières heures au minimum. Si la dernière synchronisation planifiée validée a commencé plus tôt, elle reprend à cette heure de début. Elle récupère ainsi les modifications survenues pendant une longue synchronisation, une pause ou une transaction annulée. Les synchronisations avec une date explicite ne déplacent pas ce point de reprise.

En cas d’échec de téléchargement, de stockage ou de lecture d’un fichier d’espèces, Pitchou conserve les données importées et les numéros des dossiers à reprendre. La tâche planifiée continue à avancer son point de reprise. Elle récupère les dossiers en attente dans les modifications récentes ou, hors de cette période, les redemande à DN avec des liens à jour. Pour ces reprises hors période, seuls les fichiers et leurs liens sont synchronisés. Les dossiers supprimés ou en attente de suppression sont écartés. Des empreintes des pièces manquantes au premier import permettent de les récupérer sans signaler une modification du pétitionnaire.

Chaque passage planifié effectue au plus 20 consultations supplémentaires, deux en parallèle, avec un délai global de 45 secondes pour ces consultations. Les téléchargements de fichiers conservent leurs propres délais. Les dossiers toujours indisponibles repassent en fin de liste. Tant qu’il reste des dossiers à reprendre, la tâche planifiée indique « Synchronisation incomplète », renvoie le code 1 et conserve la date du dernier succès.

Une relance manuelle ne traite que la période demandée. Elle peut réussir pour cette période sans modifier la date du dernier succès global si des dossiers restent en attente. Pour reprendre des fichiers manqués avant la mise en place de cette liste, relancer la synchronisation depuis la page « Tech » d’Admin en choisissant une date antérieure à celle indiquée après « modifiés depuis le » dans le journal de l’exécution concernée.

Pour modifier le cron : https://crontab.guru/

Pour suspendre la synchronisation DS et l’envoi des e-mails de notification, mettre `PAUSE_DN_SYNC_AND_EMAILS=true` sur Instructeur avec `scalingo env-set`, puis remettre la variable à `false` à la reprise. Laisser la pause activée sur Admin pour protéger les versions antérieures en cas de retour en arrière. Le nettoyage des sessions et des événements continue sur Instructeur. Le bouton de synchronisation de la page « Tech » d’Admin reste disponible.

La pause concerne uniquement les prochains démarrages. Avant l’opération, vérifier avec `scalingo --app <app> ps` qu’aucune tâche planifiée n’est encore en cours. À la reprise, vérifier dans les logs la date « modifiés depuis le ». Le point de reprise initial couvre les 12 heures précédant la migration. Pour une période antérieure ou après une réinitialisation de la base, utiliser `--lastModified` (commande de la section suivante).

##### Synchronisation complète ponctuelle

Parfois, notamment après des changements dans le modèle de données, il est nécessaire de synchroniser tous les dossiers

Pour le faire, on peut utiliser un [_one-off container_}(https://doc.scalingo.com/platform/app/tasks) :

```sh
scalingo --region osc-secnum-fr1 --app pitchou run --size 2XL 'pnpm --filter @pitchou/worker exec tsx sync-demarche-numerique.ts --IdSchemaDS derogation-especes-protegees --lastModified 2024-01-01'
```

### Se connecter en local

Les deux applications utilisent ProConnect. Ouvrez `/auth/login` sur l'application instructeur ou admin pour vous connecter.

Avant de lancer les seeds, renseignez `SEED_EMAIL` avec l'adresse de votre identité de test ProConnect. Les seeds accordent à ce compte les droits d'administration et les groupes de développement.

Sur staging, configurez `PITCHOU_ADMIN_EMAILS` sur l'application instructeur avec les adresses ProConnect de l'équipe, séparées par des virgules. Un redémarrage conserve les données et les droits existants. Après chaque [réinitialisation manuelle avec `just staging-reset`](documentation/ci.md#réinitialisation-manuelle-de-staging), les seeds leur accordent les droits d'administration et les ajoutent au groupe « Administrateur ». `SEED_EMAIL` est facultatif pour cet accès ; il désigne le compte de démonstration utilisé pour les données d'exemple et vaut `dev@localhost.local` par défaut.

Après restauration d'une sauvegarde, utilisez votre propre identité ProConnect. Un administrateur peut ajuster vos permissions et vos groupes dans `/utilisateurs`.

Les anciens liens secrets ne permettent plus de se connecter. La [documentation des comptes locaux](documentation/local-users-and-groups.md) décrit la configuration ProConnect et les URL de retour à enregistrer.

### GeoMCE

Pitchou maintient une API pour que GeoMCE puisse récupérer les données que Pitchou doit déclarer
(GeoMCE ne peut pas ouvrir d'API pour des raisons techniques de leur côté)

Pitchou expose une [capability url](https://w3ctag.github.io/capability-urls/) de la forme
`/declaration-geomce?secret=XXX`

Un outil permet de récupérer la capability url pour la transmettre aux personnes de GeoMCE :
`scalingo --app especes-protegees run "node outils/geomce.js --capability-url"`

En cas de compromission ou régulièrement, la capability-url peut être reset:
`scalingo --app especes-protegees run "node outils/geomce.js --reset-capability-url"`

### Outils AARRI

#### Nettoyage des données d'évènements

Les données de suivi nécessaires à AARRI sont stockées dans la table `evenement_metrique`.
Les termes de recherche, les filtres et le nombre de résultats permettent à l’équipe de repérer les recherches infructueuses et d’améliorer le moteur de recherche. [Une permission individuelle](documentation/local-users-and-groups.md) contrôle la consultation et l’export de ces événements.
La table `dossier_search` conserve chaque recherche textuelle, y compris les répétitions. La barre de recherche propose les trois dernières recherches distinctes.
L’historique des requêtes à l’API est stocké dans `external_api_request`.

Le [nettoyage hebdomadaire](cron.json) supprime les lignes de ces trois tables qui datent de plus de 50 semaines.

Depuis un environnement connecté à la base concernée, utiliser la commande suivante pour supprimer les événements, les recherches enregistrées et les requêtes à l’API d’un compte personnel. Les recherches supprimées disparaissent des suggestions de ce compte.

```sh
pnpm --filter @pitchou/worker exec tsx aarri/delete-evenements.ts --email david@example.net
```

Pour exécuter le nettoyage par ancienneté, indiquer le nombre de semaines à conserver.

```sh
pnpm --filter @pitchou/worker exec tsx aarri/delete-evenements.ts --conserver-dernières-semaines 50
```
