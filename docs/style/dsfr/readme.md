# Style - DSFR

Les fichiers ont été collés manuellement depuis le package @gouvfr/dsfr

Correctif local dans les deux fichiers `dsfr.module*.js` : `HeaderLinks` duplique les nœuds du menu mobile et met à jour leurs attributs `id` et `aria-controls` via le DOM. Conserver ce correctif lors d'une nouvelle copie si la version amont manipule encore le HTML sous forme de chaîne.
