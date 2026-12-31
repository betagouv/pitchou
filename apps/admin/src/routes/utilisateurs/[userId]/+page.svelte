<script lang="ts">
  import { can } from "#lib/access.svelte.ts";
  import UserEditor from "../UserEditor.svelte";
  import type { PageData } from "./$types";
  let { data }: { data: PageData } = $props();
  let creation = $state(0);
</script>

{#key data.current?.id ?? `nouveau-${creation}`}
  <UserEditor
    current={data.current}
    firstLoginDate={data.firstLoginDate}
    groups={can("groups:manage") ? data.groups : null}
    resetCreation={() => creation++}
    returnTo={data.returnTo}
  />
{/key}
