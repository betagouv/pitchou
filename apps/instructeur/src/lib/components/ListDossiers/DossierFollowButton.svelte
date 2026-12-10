<script lang="ts">
  type Props = {
    followed: boolean;
    /** Each resolves once the list shows the new follow state */
    follow: () => Promise<void>;
    leave: () => Promise<void>;
  };
  let { followed, follow, leave }: Props = $props();

  let pending = $state(false);
  let errorMessage = $state("");

  async function toggle() {
    if (pending) return;
    const leaving = followed;
    pending = true;
    errorMessage = "";
    try {
      await (leaving ? leave() : follow());
    } catch {
      errorMessage = leaving
        ? "Le suivi du dossier n’a pas pu être arrêté. Veuillez réessayer."
        : "Le dossier n’a pas pu être suivi. Veuillez réessayer.";
    } finally {
      pending = false;
    }
  }
</script>

<!-- A single button, whose label follows the state, keeps the focus once the list updates. -->
<button
  type="button"
  class="follow-button fr-btn fr-btn--tertiary-no-outline fr-btn--sm relative z-10 {followed
    ? 'fr-icon-star-fill'
    : 'fr-icon-star-line'}"
  aria-disabled={pending}
  onclick={toggle}
>
  {followed ? "Ne plus suivre" : "Suivre"}
</button>
{#if errorMessage}
  <!-- Placed on its own row of the card's project grid, so the icon and the title keep theirs. -->
  <p class="col-span-full row-start-2 fr-error-text fr-mt-0 fr-text--sm" role="alert">
    {errorMessage}
  </p>
{/if}

<style>
  .follow-button {
    width: 2rem;
    height: 2rem;
  }

  /* A pending change greys the star out, as app.css does for any aria-disabled button. */
  .follow-button:not([aria-disabled="true"]) {
    color: var(--blue-france-main-525, #6a6af4);
  }

  .follow-button::before {
    --icon-size: 1.5rem;
    width: 1.5rem;
    height: 1.5rem;
  }
</style>
