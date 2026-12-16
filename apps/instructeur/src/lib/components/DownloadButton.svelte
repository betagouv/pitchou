<script lang="ts">
  type Props = {
    label?: string;
    makeFilename: () => string;
    classname?: string;
    style?: string;
    makeFileContentBlob: () => Blob | Promise<Blob>;
  };

  let {
    label = "Télécharger",
    makeFilename,
    classname = "fr-btn fr-btn--lg",
    makeFileContentBlob,
    style,
  }: Props = $props();

  let downloading = $state(false);
  let failed = $state(false);

  async function onClick() {
    downloading = true;
    failed = false;
    try {
      const link = document.createElement("a");
      link.download = makeFilename();
      link.href = URL.createObjectURL(await makeFileContentBlob());
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    } catch {
      failed = true;
    } finally {
      downloading = false;
    }
  }
</script>

<button type="button" class={classname} onclick={onClick} disabled={downloading} {style}>
  {label}
</button>
{#if failed}
  <p role="alert" class="fr-error-text">
    Le téléchargement a échoué. Vérifiez votre connexion et réessayez.
  </p>
{/if}
