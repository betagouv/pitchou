<script lang="ts">
  import PageHelp from "#lib/components/PageHelp.svelte";
</script>

<PageHelp title="Activités et libellés">
  <ul class="!m-0 list-disc !pl-5 text-sm">
    <li>
      Chaque dossier porte un libellé « Activité principale » saisi dans Démarches Numériques.
    </li>
    <li>
      Ces libellés sont rattachés à une <strong>activité Pitchou</strong> : quand un libellé est renommé
      côté Démarches Numériques, rattachez le nouveau libellé à l'activité existante pour que les dossiers
      restent regroupés.
    </li>
    <li>
      Les activités sont classées dans des <strong>groupes thématiques</strong> colorés. Cliquez sur une
      activité pour la renommer, gérer ses libellés ou changer son groupe.
    </li>
  </ul>

  <p class="fr-mt-2w">
    Le bouton + ajoute une activité. Les libellés à vérifier correspondent aux rattachements à
    contrôler après une synchronisation. Les modifications du référentiel s'appliquent au
    regroupement des dossiers existants.
  </p>
</PageHelp>
