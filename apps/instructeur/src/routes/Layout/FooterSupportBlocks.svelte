<script lang="ts">
  type Props = {
    /** The DREAL/DDT orientation block only makes sense for signed-in instructeurs. */
    withOrientationBlock?: boolean;
  };

  let { withOrientationBlock = true }: Props = $props();
</script>

<!-- Help and orientation blocks of the footer: support contact, and the entry points
     shared with porteurs de projet (pre-filled form, species list). -->
<div class="grid gap-4 {withOrientationBlock ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}">
  <section
    class="rounded-[0.25rem] border border-[color:var(--border-default-grey)] bg-[var(--background-default-grey)] fr-p-2w"
  >
    <h3 class="fr-text--sm fr-mb-1w">Besoin d’aide pour utiliser Pitchou ?</h3>
    <p class="@container fr-text--sm fr-mb-1w">
      <a
        class="fr-link fr-text--sm [overflow-wrap:anywhere]"
        href="mailto:support@pitchou.beta.gouv.fr"
      >
        support@<wbr />pitchou.beta.gouv.fr
      </a>
      <span class="hidden @min-[20rem]:inline" aria-hidden="true"> – </span>
      <br class="@min-[20rem]:hidden" />
      <a class="fr-link fr-text--sm whitespace-nowrap" href="tel:+33775664398">07 75 66 43 98</a>
    </p>
    <p class="fr-text--sm fr-mb-2w text-balance">
      <a
        class="fr-link fr-text--sm"
        href="https://rencontre-territoires.jamespot.pro/group/132"
        target="_blank"
        rel="noopener external"
        title="Communauté Pitchou sur Rencontre des territoires - nouvelle fenêtre"
      >
        Communauté Pitchou sur Rencontre des territoires
      </a>
    </p>
    <a
      class="fr-btn fr-btn--secondary fr-btn--sm"
      href="https://docs.pitchou.beta.gouv.fr/"
      target="_blank"
      rel="noopener external"
      title="Documentation et FAQ - nouvelle fenêtre"
    >
      Documentation et FAQ
    </a>
  </section>

  {#if withOrientationBlock}
    <section
      class="rounded-[0.25rem] border border-[color:var(--border-default-grey)] bg-[var(--background-default-grey)] fr-p-2w"
    >
      <h3 class="fr-text--sm fr-mb-2w">
        DREAL, DDT → Besoin d’orienter les porteurs de projet vers le bon formulaire&nbsp;?
      </h3>
      <a class="fr-btn fr-btn--secondary fr-btn--sm" href="/preremplissage-derogation">
        Générer un formulaire pré-rempli
      </a>
    </section>
  {/if}

  <section
    class="rounded-[0.25rem] border border-[color:var(--border-default-grey)] bg-[var(--background-default-grey)] fr-p-2w"
  >
    <h3 class="fr-text--sm fr-mb-2w">
      Porteurs de projet → Besoin de générer une liste d’espèces protégées et les impacts
      associés&nbsp;?
    </h3>
    <a class="fr-btn fr-btn--secondary fr-btn--sm" href="/saisie-especes">
      Saisie des espèces protégées
    </a>
  </section>
</div>
