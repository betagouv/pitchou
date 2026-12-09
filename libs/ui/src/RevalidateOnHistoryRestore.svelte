<script lang="ts">
  let { enabled }: { enabled: boolean } = $props();
  let hiddenForRestore = false;

  function hideCachedPage(event: PageTransitionEvent) {
    // Hide private content before the browser freezes the page.
    if (enabled && event.persisted) {
      hiddenForRestore = true;
      document.body.style.display = "none";
    }
  }

  function revalidateCachedPage(event: PageTransitionEvent) {
    if (event.persisted && (hiddenForRestore || enabled)) {
      document.body.style.display = "none";
      window.location.reload();
    }
  }
</script>

<svelte:window onpagehide={hideCachedPage} onpageshow={revalidateCachedPage} />
