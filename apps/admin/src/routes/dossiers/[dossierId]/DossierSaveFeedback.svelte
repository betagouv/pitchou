<script lang="ts">
  let {
    saveError,
    hasPendingEdits,
    hasPendingFiles,
  }: {
    saveError: string | null;
    hasPendingEdits?: boolean;
    hasPendingFiles: boolean;
  } = $props();

  // Only add a tab stop when a long error needs keyboard scrolling.
  function focusWhenScrollable(element: HTMLElement) {
    const observer = new ResizeObserver(() => {
      if (element.scrollHeight > element.clientHeight) element.tabIndex = 0;
      else element.removeAttribute("tabindex");
    });
    observer.observe(element);
    return () => observer.disconnect();
  }
</script>

<p
  class={[
    "fr-alert fr-alert--sm sticky bottom-0 z-20 bg-[var(--background-default-grey)]",
    saveError
      ? "fr-alert--error max-h-(--save-error-height) overflow-y-auto wrap-anywhere"
      : "fr-alert--info",
  ]}
  role={saveError ? "alert" : "status"}
  {@attach saveError ? focusWhenScrollable : undefined}
>
  {#if saveError}
    {saveError}
  {:else}
    {#if hasPendingEdits}Vos dernières modifications ne sont pas enregistrées.{/if}
    {hasPendingFiles
      ? "Cliquez sur « Enregistrer » pour joindre les nouveaux fichiers au dossier."
      : "Cliquez à nouveau sur « Enregistrer »."}
  {/if}
</p>
