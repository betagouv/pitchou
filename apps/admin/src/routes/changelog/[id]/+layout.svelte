<script lang="ts">
  import { page } from "$app/state";
  import type { LayoutProps } from "./$types";

  let { children }: LayoutProps = $props();
</script>

<!-- A history jump can switch entries directly. Each entry needs its own editor and autosave. -->
{#key page.params.id}
  {@render children()}
{/key}
