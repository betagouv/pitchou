<script lang="ts">
  import TmpStats from "./TmpStats.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<TmpStats stats={data.stats} year={data.year} />
