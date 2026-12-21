<script lang="ts"></script>

<svelte:head>
  <title>Données personnelles — Pitchou</title>
</svelte:head>

{#snippet DDEP()}
  DDEP (Demande de Dérogation Espèces Protégées)
{/snippet}

<div class="fr-container fr-mt-2w fr-mb-6w">
  <h1>Données personnelles</h1>

  <p>
    <a href="https://beta.gouv.fr/startups/pitchou.html">Pitchou est une startup d'État</a> qui fabrique
    notamment un produit numérique à destination des porteurs de projet (personnes physiques ou morales
    qui déposent des demandes de dérogation espèces protégées (DDEP)) et des instructeurs·rices espèces
    protégées dans différentes DREAL et DDT(M) qui gèrent et instruisent ces demandes.
  </p>
  <p>
    Ce produit numérique collecte et traite des données à caractère personnelles (au sens de
    <a href="https://www.cnil.fr/fr/reglement-europeen-protection-donnees/chapitre1#Article4"
      >l'article 4.1 du RGPD (Règlement Général sur la Protection des Données)</a
    >)
  </p>
  <p>
    Cette page liste les données collectées pour les porteurs de projet et les instructrices et
    explique leur traitement.
  </p>

  <h2>Données personnelles collectées</h2>

  <h3>Pour les porteurs de projet</h3>
  <h4>Données collectées</h4>
  <p>
    Pour les porteurs de projet, les données personnelles collectées se restreignent strictement aux
    données du dossier déposé et aux échanges par messagerie avec les instructeurs·rices {@render DDEP()}.
  </p>

  <h4>Traitement</h4>
  <p>
    Leur traitement est restreint strictement à ce qui est nécessaire pour mener à bien
    l'instruction du dossier. Des statistiques anonymisées peuvent aussi avoir lieu ponctuellement.
  </p>

  <h4>Licéité</h4>
  <p>
    Les traitements sont nécessaires à l'exécution de la mission de service public qu'est
    l'instruction des dossiers
    {@render DDEP()}.
  </p>

  <h4>Durée de conservation</h4>
  <p>
    Les dossiers sont conservés toute la durée de leur instruction (à titre indicatif, cette durée
    est typiquement entre 3 mois et 2 ans).
  </p>
  <p>
    Dans le cas où le dossier fait l'objet d'une dérogation, il est conservé tout le temps
    d'exécution de la dérogation (à titre indicatif, cette durée est typiquement entre 1 et 30 ans
    selon les dossiers et les mesures de compensation choisies).
  </p>
  <p>
    Dans tous les cas, les données sont conservées 5 ans après la clôture du dossier au cas où une
    procédure contentieux à propos de l'instruction {@render DDEP()} aurait lieu.
  </p>

  <h3>Pour les instructeur.rices</h3>
  <h4>Données collectées</h4>
  <p>
    Pitchou collecte les données personnelles liées au travail d'instruction des dossiers (par
    exemple, si une instructrice suit un dossier, nous stockons qu'elle suit le dossier pour pouvoir
    lui fournir la liste des dossiers qu'elle suit).
  </p>
  <p>Pitchou collecte aussi des données d'activité des actions suivantes :</p>
  <ul>
    <li>Se connecter</li>
    <li>Rejoindre ou être ajouté à un groupe d'instructeurs</li>
    <li>Chercher un dossier (recherche + filtres)</li>
    <li>Accéder aux nouveaux dossiers déposés</li>
    <li>Afficher les dossiers que je suis</li>
    <li>Accéder au dossier et ses pièces jointes</li>
    <li>Accéder à la liste d’espèces et télécharger la liste</li>
    <li>Suivre d’un dossier</li>
    <li>Modifier le commentaire</li>
    <li>Changer de phase</li>
    <li>Changer la prochaine action attendue de ?</li>
    <li>Ajouter une saisine/avis CNPN/CSRPN (fichiers/dates)</li>
    <li>Ajouter une décision administrative</li>
    <li>Générer un document à partir des informations présentes dans Pitchou</li>
    <li>Effectuer un contrôle</li>
    <li>Demander une correction</li>
    <li>Envoyer une demande de complément</li>
  </ul>
  <p>
    Pour chacune de ces activités, Pitchou enregistre le compte, le type d’action, la date et
    l’heure. Pour améliorer la recherche de dossiers, Pitchou enregistre le texte saisi, les filtres
    utilisés et le nombre de résultats. Seules les personnes disposant d’une autorisation spécifique
    peuvent consulter et exporter ces événements dans l’administration. Pitchou conserve aussi
    l’historique de vos recherches pour vous proposer les trois dernières recherches distinctes.
  </p>
  <p>
    Pitchou conserve aussi un historique des requêtes à l’API. Il comprend la date et l’heure,
    l’opération appelée, le code de réponse, la durée de traitement et, selon l’opération, les
    identifiants du dossier, du groupe ou du fichier demandé. Quand Pitchou reconnaît le compte ou
    le service appelant, il enregistre son identifiant et celui de la clé si elle est connue. Pour
    les recherches de dossiers autorisées, il conserve aussi le texte de la recherche et les filtres
    utilisés.
  </p>

  <h4>Traitement</h4>
  <p>
    Les données d'instruction sont utilisées pour restituer aux instructrices leur travail sur le
    dossier. Occasionnellement, des statistiques anonymisées peuvent être produites sur l'ensemble
    des dossiers d'un service.
  </p>
  <p>
    Les données d'activités sont utilisées par l'équipe Pitchou pour nourrir la
    <a
      href="https://doc.incubateur.net/communaute/gerer-son-produit/aide-a-la-mise-en-application-des-standards/pourquoi-le-deploiement-dun-service-public-en-ligne-est-il-important/methode-aarri"
      >méthodologie AARRI</a
    >. Elles sont <a href="/stats">agrégées sous forme d'indicateurs</a> pour comprendre l'évolution de
    l'usage de la plateforme Pitchou. Ces données peuvent aussi être réutilsées pour contacter les instructrices
    afin de mieux comprendre leur utilisation de la plateforme.
  </p>
  <p>
    L’équipe Pitchou utilise l’historique des requêtes pour comprendre l’utilisation de l’API et
    diagnostiquer les erreurs.
  </p>

  <h4>Licéité</h4>
  <p>
    Les données et traitement d'instructions sont nécessaires à l'exécution du contrat entre les
    instructrices et Pitchou.
  </p>
  <p>
    Les données et traitements liés à l'activité sont nécessaires à l'exécution de la mission de
    service public poursuivie par l'équipe Pitchou.
  </p>

  <h4>Durée de conservation</h4>
  <p>
    Les données liées à l'instruction sont conservées tout le long de l'instruction du dossier, puis
    le temps de la durée de dérogation, puis 5 ans après la clôture du dossier.
  </p>
  <p>
    Chaque semaine, Pitchou supprime les événements d’activité, les recherches de dossiers et les
    requêtes à l’API qui datent de plus de 50 semaines.
  </p>

  <h2>Protection des données personnelles</h2>
  <p>
    Les données personnelles sont stockées dans une base de données dont l'accès direct est
    restreint aux personnes compétentes à manipuler une base de données de l'équipe Pitchou.
  </p>
  <p>
    Les accès indirects aux données (via l'interface pitchou) ont lieu via connexion HTTPS
    uniquement pour les personnes qui ont un droit d'accès.
  </p>

  <h2>Exercice des droits</h2>
  <p>
    Vous pouvez demander à <a href="mailto:pitchou@beta.gouv.fr">l'équipe Pitchou</a> la suppression de
    vos données personnelles.
  </p>

  <h2>Délégué à la protection des données</h2>
  <p>M. Olivier FUCHS</p>
  <p>Fonction du délégué à la protection des données : Directeur des affaires juridiques</p>
  <p>
    Email :
    <a href="mailto:dpd.daj.sg@developpement-durable.gouv.fr"
      >dpd.daj.sg@developpement-durable.gouv.fr</a
    >
  </p>
  <p>Téléphone : 01 40 81 21 22</p>
</div>
