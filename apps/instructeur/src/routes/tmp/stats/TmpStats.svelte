<script lang="ts">
  import TagPhase from "#lib/components/TagPhase.svelte";
  import type { PageData } from "./$types";
  let { stats, year }: Pick<PageData, "stats" | "year"> = $props();
</script>

<div class="fr-grid-row fr-mt-6w fr-grid-row--center">
  <article class="fr-col">
    <header class="fr-mb-2w">
      <h1>Des stats pour les chefs DREAL N-A</h1>
    </header>

    <section>
      <h2 class="fr-mt-2w">Nombre de dossiers&nbsp;: {stats.total} dossiers affichés</h2>
    </section>

    <section>
      <h2>Dossiers avec AP</h2>
      <ul>
        <li>
          <strong>
            Nombre de dossiers en phase <TagPhase phase="Contrôle" size="SM"></TagPhase> (avec AP)
          </strong>&nbsp;: {stats.controle}
        </li>
        <li>
          <strong>
            Nombre de dossiers en phase <TagPhase phase="Contrôle" size="SM"></TagPhase>
            avec AP pris en {year}
          </strong>&nbsp;: {stats.currentYear}
        </li>
        <li>
          <strong>
            Nombre de dossiers en phase <TagPhase phase="Contrôle" size="SM"></TagPhase>
            avec AP pris en {year - 1}
          </strong>&nbsp;: {stats.previousYear}
        </li>
      </ul>
    </section>

    <section>
      <h2>Accompagnement</h2>
      <ul>
        <li>
          <strong>
            Nombre de dossiers actuellement en phase <TagPhase
              phase="Accompagnement amont"
              size="SM"
            ></TagPhase>
          </strong>&nbsp;: {stats.accompagnement}
        </li>
        <li>
          <strong>
            Nombre de dossiers actuellement en phase <TagPhase
              phase="Accompagnement amont"
              size="SM"
            ></TagPhase>
            qui ont moins de 3 ans
          </strong>&nbsp;: {stats.recent}
        </li>
        <li>
          <strong>
            Nombre de dossiers non-scientifiques actuellement en phase <TagPhase
              phase="Accompagnement amont"
              size="SM"
            ></TagPhase>
            qui ont moins de 3 ans
          </strong>&nbsp;: {stats.recentNonScientific}
        </li>
      </ul>
    </section>
  </article>
</div>
