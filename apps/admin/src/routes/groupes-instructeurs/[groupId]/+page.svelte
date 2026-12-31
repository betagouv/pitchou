<script lang="ts">
  import GroupEditor from "../GroupEditor.svelte";
  import type { PageData } from "./$types";
  let { data }: { data: PageData } = $props();
  let creation = $state(0);
</script>

{#key data.current?.id ?? `nouveau-${creation}`}
  <GroupEditor {data} current={data.current} resetCreation={() => creation++} />
{/key}
