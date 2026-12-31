<script lang="ts">
  import { page } from "$app/state";
  import type { LayoutProps } from "./$types";

  let { children }: LayoutProps = $props();
</script>

<!-- A history jump can switch dossiers directly. Reset the form and access panel only when the dossier changes. -->
{#key page.params.dossierId}
  {@render children()}
{/key}
